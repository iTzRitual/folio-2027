import { useLoader } from "@react-three/fiber";
import { CONFIG } from "@/config/constants";
import { WorkstationTextureLoader } from "../Workstation/WorkstationTextureLoader";

const desk = CONFIG.mobile.DESK;

export function StudioFloor({ surfaceY }: { surfaceY: number }) {
  const floor = useLoader(WorkstationTextureLoader, desk.FLOOR_URL);
  return (
    <mesh name="StudioFloor" raycast={() => null} position={[-.42, surfaceY - .717, .28]} rotation={[-Math.PI / 2, 0, 0]}>
      <planeGeometry args={[3.8, 2.04]} />
      <meshBasicMaterial map={floor} toneMapped={false} />
    </mesh>
  );
}
