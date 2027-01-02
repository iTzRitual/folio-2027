"use client";

import { useEffect, useMemo } from "react";
import { useGLTF } from "@react-three/drei";
import { useThree } from "@react-three/fiber";
import { MathUtils, Mesh, type Object3D } from "three";
import { CONFIG } from "@/config/constants";
import { useDebugSettings } from "@/context/DebugSettingsContext";
import { mobileSpeakers, tabletFactor } from "@/lib/workstationFrame";

export function EdifierSpeakers({ supportY, portrait }: { supportY: number; portrait: boolean }) {
  const { scene } = useGLTF(CONFIG.workstation.SPEAKER_MODEL_URL);
  const models = useMemo(() => ["Edifier_Passive", "Edifier_Active"].map((name, index) => {
    const source = scene.getObjectByName(name);
    if (!source) throw new Error(`Missing speaker model: ${name}`);
    const model = source.clone(true);
    model.traverse(object => {
      if (!(object instanceof Mesh)) return;
      if (object.name.startsWith("Walnut")) object.name = index ? "RightSpeakerCase" : "LeftSpeakerCase";
      object.raycast = () => null;
      object.material = Array.isArray(object.material) ? object.material.map(material => material.clone()) : object.material.clone();
    });
    return model;
  }), [scene]);
  useEffect(() => () => {
    for (const model of models) model.traverse(object => {
      if (object instanceof Mesh) (Array.isArray(object.material) ? object.material : [object.material]).forEach(material => material.dispose());
    });
  }, [models]);
  return <SpeakerPair supportY={supportY} portrait={portrait} models={models} />;
}

export function SpeakerPair({ supportY, portrait, models }: {
  supportY: number; portrait: boolean; models?: Object3D[];
}) {
  const { workstation } = useDebugSettings();
  const tablet = useThree(state => portrait ? tabletFactor(state.size.width / state.size.height) : 0);
  const positions = portrait
    ? mobileSpeakers(workstation.monitorPosition.x, tablet)
    : [workstation.leftSpeakerPosition, workstation.rightSpeakerPosition];
  const size = CONFIG.workstation.SPEAKER_SIZE;
  return <>
    {positions.map((position, index) => <group
      key={index}
      name={index ? "RightSpeaker" : "LeftSpeaker"}
      position={[position.x, supportY + position.y, position.z]}
      rotation={[0, MathUtils.degToRad(CONFIG.workstation.SPEAKER_YAW) * (index ? -1 : 1), 0]}
    >
      {models ? <primitive object={models[index]} /> : <mesh position-y={size.y / 2}>
        <boxGeometry args={[size.x, size.y, size.z]} />
        <meshStandardMaterial color={CONFIG.mobile.DESK.SPEAKERS.finish} />
      </mesh>}
    </group>)}
  </>;
}
