"use client";

import { useThree } from "@react-three/fiber";
import { useContext, useEffect, useMemo, useRef } from "react";
import { CanvasTexture, MathUtils, SRGBColorSpace, type MeshBasicMaterial } from "three";
import { CONFIG } from "@/config/constants";
import { useHeroLayout } from "@/context/HeroLayoutContext";
import { ScenePreparationContext } from "@/context/ScenePreparationContext";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { applyCurlShader } from "@/lib/detailsCurl";
import type { DetailsLayout } from "@/lib/detailsLayout";
import { useCurlFade } from "./useCurlFade";

type Sculpture = DetailsLayout["qualifications"]["courses"]["sculptures"][number];
const C = CONFIG.courses;

function createSurface(src: string) {
    const canvas = document.createElement("canvas");
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    const ctx = canvas.getContext("2d")!;
    const image = new Image();
    let frames = 0;
    let side = 1;
    return {
        map,
        async load() {
            image.src = src;
            await image.decode();
            const n = image.naturalWidth;
            const margin = C.FRAME_MARGIN;
            const pitch = n + margin * 2;
            frames = image.naturalHeight / n;
            side = Math.ceil(Math.sqrt(frames));
            canvas.width = canvas.height = side * pitch;
            for (let i = 0; i < frames; i++) {
                ctx.drawImage(image, 0, i * n, n, n, (i % side) * pitch + margin, Math.floor(i / side) * pitch + margin, n, n);
            }
            map.repeat.setScalar(n / canvas.width);
            map.needsUpdate = true;
        },
        paint(turn: number) {
            if (!frames) return;
            const frame = Math.round((turn + 1) * .5 * (frames - 1));
            const inset = C.FRAME_MARGIN / canvas.width;
            map.offset.set((frame % side) / side + inset, 1 - (Math.floor(frame / side) + 1) / side + inset);
        },
    };
}

export function CourseSculpture({ item, ready }: { item: Sculpture; ready: boolean }) {
    const { pxTo3DWidth: unit, pxTo3DHeight: vertical, size } = useHeroLayout();
    const reduced = usePrefersReducedMotion();
    const material = useRef<MeshBasicMaterial>(null);
    const state = useRef({ x: -1, y: -1, tap: false, pulse: C.TAP as number, elapsed: 0, turn: 0 });
    const surface = useMemo(() => createSurface(item.image), [item.image]);
    const gl = useThree(state => state.gl);
    const preparation = useContext(ScenePreparationContext);
    useEffect(() => {
        let cancelled = false;
        const pending = preparation?.pending;
        pending?.add(surface);
        void surface.load().then(() => {
            if (cancelled || !pending) return;
            surface.paint(0);
            gl.initTexture(surface.map);
        }, () => {}).catch(error => preparation?.fail(error)).finally(() => {
            if (!cancelled) pending?.delete(surface);
        });
        return () => {
            cancelled = true;
            pending?.delete(surface);
            surface.map.dispose();
        };
    }, [surface, gl, preparation]);

    useEffect(() => {
        if (!ready || reduced) return;
        const s = state.current;
        const leave = () => { s.x = s.y = -1; };
        const move = (e: PointerEvent) => {
            if (e.pointerType === "touch") return;
            s.x = e.clientX;
            s.y = e.clientY;
        };
        const tap = (e: PointerEvent) => {
            if (e.pointerType !== "touch") return;
            s.x = e.clientX;
            s.y = e.clientY;
            s.tap = true;
        };
        window.addEventListener("pointermove", move, { passive: true });
        window.addEventListener("pointerup", tap);
        document.documentElement.addEventListener("pointerleave", leave);
        return () => {
            window.removeEventListener("pointermove", move);
            window.removeEventListener("pointerup", tap);
            document.documentElement.removeEventListener("pointerleave", leave);
        };
    }, [ready, reduced]);

    const { groupRef } = useCurlFade((visible, delta, position) => {
        if (!ready || !material.current) return;
        const s = state.current;
        const top = size.height / 2 - position.y / vertical - item.size / 2;
        const left = size.width / 2 + position.x / unit - item.size / 2;
        const inside = s.x >= left && s.x < left + item.width && s.y >= top && s.y < top + item.height;
        if (s.tap) {
            if (inside) s.pulse = 0;
            s.tap = false;
            s.x = s.y = -1;
        }
        if (top > size.height || top + item.size < 0 || visible < CONFIG.detailsReveal.MIN_VISIBLE_OPACITY) return;
        s.elapsed += Math.min(delta, CONFIG.detailsReveal.MAX_FRAME_DELTA);
        const time = s.elapsed - CONFIG.detailsTimings.BODY_DELAY - item.order * CONFIG.detailsTimings.BODY_STAGGER_STEP;
        material.current.opacity = reduced ? 1 : MathUtils.smoothstep(time, 0, CONFIG.copy.DURATION);
        s.pulse = Math.min(C.TAP, s.pulse + delta);
        const pulse = s.pulse / C.TAP;
        const entry = 1 - MathUtils.smoothstep(time, 0, C.ENTRY);
        const spin = .73 * entry + Math.sin(pulse * Math.PI * 2) * (1 - pulse * .64);
        const hover = inside && s.x >= 0 ? 2 * (s.x - left) / item.width - 1 : 0;
        const target = MathUtils.clamp(hover + (item.order === 2 ? -spin : spin), -1, 1);
        s.turn = reduced ? 0 : MathUtils.damp(s.turn, target, C.TURN_SPEED, delta);
        surface.paint(s.turn);
    });

    return (
        <group ref={groupRef} position={[item.size * unit / 2, -(item.top + item.size / 2) * vertical, 0]}>
            <mesh>
                <planeGeometry args={[item.size * unit, item.size * vertical, 1, CONFIG.detailsCurl.GLYPH_DETAIL]} />
                <meshBasicMaterial ref={material} map={surface.map} transparent opacity={0} depthWrite={false}
                    toneMapped={false} onBeforeCompile={applyCurlShader} />
            </mesh>
        </group>
    );
}
