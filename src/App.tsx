import { useRef, useEffect } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { useGLTF, useAnimations } from '@react-three/drei';
import * as THREE from 'three';

function Cocodrilo() {
  const { nodes, animations } = useGLTF('/cocodrilo_interactivo.glb') as any;
  const { ref, actions, mixer } = useAnimations(animations);

  // Forzamos la captura de los nodos tanto si Three.js los leyó como Bone o como Object3D/Mesh
  // Nota: Three.js sanitiza los nombres eliminando los puntos, por lo que 'ojo.R' se convierte en 'ojoR'
  const huesoOjoR = useRef<any>(nodes['ojoR'] || nodes['ojo.R']);
  const huesoOjoL = useRef<any>(nodes['ojoL'] || nodes['ojo.L']);
  const huesoBrilloR = useRef<any>(nodes['brilloR'] || nodes['brillo.R']);
  const huesoBrilloL = useRef<any>(nodes['brilloL'] || nodes['brillo.L']);

  const esqueletoMaestro = useRef<THREE.Skeleton | null>(null);

  // Guardar las posiciones de origen originales de los huesos
  const posOrigOjoR = useRef<THREE.Vector3 | null>(null);
  const posOrigOjoL = useRef<THREE.Vector3 | null>(null);
  const posOrigBrilloR = useRef<THREE.Vector3 | null>(null);
  const posOrigBrilloL = useRef<THREE.Vector3 | null>(null);

  // Tus límites exactos medidos en Blender
  const LIMITES = {
    ojo: {
      maxX: 0.939293, minX: -1.05972,
      maxY: 0.907181, minY: -0.666336,
    },
    brillo: {
      maxX: 0.76577, minX: -0.699181,
      maxY: 0.449474, minY: -0.7129,
    }
  };
  const velBrilloR = useRef(new THREE.Vector3());
  const velBrilloL = useRef(new THREE.Vector3());

  useEffect(() => {
    // Clonamos la posición original de descanso de cada hueso
    if (huesoOjoR.current && !posOrigOjoR.current) posOrigOjoR.current = huesoOjoR.current.position.clone();
    if (huesoOjoL.current && !posOrigOjoL.current) posOrigOjoL.current = huesoOjoL.current.position.clone();
    if (huesoBrilloR.current && !posOrigBrilloR.current) posOrigBrilloR.current = huesoBrilloR.current.position.clone();
    if (huesoBrilloL.current && !posOrigBrilloL.current) posOrigBrilloL.current = huesoBrilloL.current.position.clone();

    // 1. ELIMINAR TRACKS DE ANIMACIÓN DE LOS OJOS
    // Para evitar que el AnimationMixer sobreescriba nuestra lógica manual, removemos los tracks de los ojos y brillos
    if (animations && animations.length > 0) {
      animations.forEach((clip: any) => {
        clip.tracks = clip.tracks.filter((track: any) =>
          !track.name.includes('ojo') && !track.name.includes('brillo')
        );
      });
    }

    // 2. RASTREO Y DESBLOQUEO DE MATRICES
    if (ref.current) {
      ref.current.traverse((child: any) => {
        if (child.isSkinnedMesh && child.skeleton) {
          esqueletoMaestro.current = child.skeleton;
        }

        // Si el mezclador guardó canales estáticos para estos elementos, los independizamos
        if (child.name && (child.name.includes('ojo') || child.name.includes('brillo'))) {
          child.matrixAutoUpdate = true;
          child.matrixWorldNeedsUpdate = true;
        }

        if (child.isMesh) {
          child.frustumCulled = false;
          if (child.morphTargetInfluences) {
            child.matrixAutoUpdate = true;
          }
        }
      });
    }

    // 3. ACTIVAR ANIMACIONES
    if (actions) {
      mixer.stopAllAction();
      Object.keys(actions).forEach((nombre) => {
        const accion = actions[nombre];
        if (accion) {
          accion.reset().play().setEffectiveWeight(1);
        }
      });
    }
  }, [actions, mixer, ref, animations]);

  useFrame((state) => {
    // --- 1° PASO: RELOJ MAESTRO DE ANIMACIÓN ---
    const clipPrincipal = animations[0];
    if (clipPrincipal && mixer) {
      // Como estamos removiendo los tracks, esto ya no afectará a los ojos
      mixer.setTime(state.clock.getElapsedTime() % clipPrincipal.duration);
    }

    // --- 2° PASO: MAPEO DEL CURSOR ---
    const { x, y } = state.pointer;

    // Convertimos a círculo (radio máximo de 1)
    // Invertimos la X (-x) porque el cocodrilo está rotado de frente
    let pointerX = -x;
    let pointerY = y;

    const length = Math.sqrt(pointerX * pointerX + pointerY * pointerY);
    if (length > 1) {
      pointerX /= length;
      pointerY /= length;
    }

    // Mapeamos a los límites respectivos dependiendo de si es positivo o negativo
    const targetOjoX = pointerX > 0 ? pointerX * LIMITES.ojo.maxX : pointerX * Math.abs(LIMITES.ojo.minX);
    const targetOjoY = pointerY > 0 ? pointerY * LIMITES.ojo.maxY : pointerY * Math.abs(LIMITES.ojo.minY);

    const targetBrilloX = pointerX > 0 ? pointerX * LIMITES.brillo.maxX : pointerX * Math.abs(LIMITES.brillo.minX);
    const targetBrilloY = pointerY > 0 ? pointerY * LIMITES.brillo.maxY : pointerY * Math.abs(LIMITES.brillo.minY);

    // --- 3° PASO: EMPUJE RESPECTO AL ORIGEN ORIGINAL ---
    // Bloqueamos el eje Z utilizando la posición original posOrigOjoR.current.z

    if (huesoOjoR.current && posOrigOjoR.current) {
      huesoOjoR.current.position.x = posOrigOjoR.current.x + targetOjoX;
      huesoOjoR.current.position.y = posOrigOjoR.current.y + targetOjoY;
      huesoOjoR.current.position.z = posOrigOjoR.current.z; // Eje Z bloqueado
    }
    if (huesoOjoL.current && posOrigOjoL.current) {
      huesoOjoL.current.position.x = posOrigOjoL.current.x + targetOjoX;
      huesoOjoL.current.position.y = posOrigOjoL.current.y + targetOjoY;
      huesoOjoL.current.position.z = posOrigOjoL.current.z; // Eje Z bloqueado
    }

    // Física de amortiguación elástica aplicada a los brillos (bloqueando eje Z local)
    const k = 0.12;
    const amortiguacion = 0.82;

    if (huesoBrilloR.current && posOrigBrilloR.current) {
      const distX = (posOrigBrilloR.current.x + targetBrilloX) - huesoBrilloR.current.position.x;
      const distY = (posOrigBrilloR.current.y + targetBrilloY) - huesoBrilloR.current.position.y;
      const distZ = posOrigBrilloR.current.z - huesoBrilloR.current.position.z; // Eje Z bloqueado

      velBrilloR.current.x = (velBrilloR.current.x + distX * k) * amortiguacion;
      velBrilloR.current.y = (velBrilloR.current.y + distY * k) * amortiguacion;
      velBrilloR.current.z = (velBrilloR.current.z + distZ * k) * amortiguacion;

      huesoBrilloR.current.position.x += velBrilloR.current.x;
      huesoBrilloR.current.position.y += velBrilloR.current.y;
      huesoBrilloR.current.position.z += velBrilloR.current.z;
    }

    if (huesoBrilloL.current && posOrigBrilloL.current) {
      const distX = (posOrigBrilloL.current.x + targetBrilloX) - huesoBrilloL.current.position.x;
      const distY = (posOrigBrilloL.current.y + targetBrilloY) - huesoBrilloL.current.position.y;
      const distZ = posOrigBrilloL.current.z - huesoBrilloL.current.position.z; // Eje Z bloqueado

      velBrilloL.current.x = (velBrilloL.current.x + distX * k) * amortiguacion;
      velBrilloL.current.y = (velBrilloL.current.y + distY * k) * amortiguacion;
      velBrilloL.current.z = (velBrilloL.current.z + distZ * k) * amortiguacion;

      huesoBrilloL.current.position.x += velBrilloL.current.x;
      huesoBrilloL.current.position.y += velBrilloL.current.y;
      huesoBrilloL.current.position.z += velBrilloL.current.z;
    }

    // --- 4° PASO: FORZAR ACTUALIZACIÓN DE INTERFACES ---
    if (esqueletoMaestro.current) {
      esqueletoMaestro.current.update();
    }
  });

  return (
    <primitive
      ref={ref}
      object={nodes.Scene || nodes.RootNode}
      rotation={[0, Math.PI, 0]}
      position={[0, -0.6, 0]}
      scale={[1.6, 1.6, 1.6]}
    />
  );
}

export default App;
function App() {
  return (
    <div style={{ width: '100vw', height: '100vh', backgroundColor: '#1a1a1a', margin: 0, overflow: 'hidden' }}>
      <Canvas camera={{ position: [0, 0, 3.8], fov: 45 }}>
        <ambientLight intensity={2.2} />
        <directionalLight position={[0, 5, 5]} intensity={1.5} />
        <Cocodrilo />
      </Canvas>
    </div>
  );
}