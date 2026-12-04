// Three.js view: renderer, scene, camera, the built scene, and the car views. main.js hands it the
// physics state once per frame through render(); nothing here changes that state.
import * as THREE from 'three';
import { buildScene } from './world-scene.js';
import { PlayerCarView, TrafficView } from './car-mesh.js';

export function createView(canvas, fov) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(fov, 1, 0.05, 900);
  buildScene(scene);
  const player = new PlayerCarView(scene, camera);   // player mesh joins the scene before any AI car
  const traffic = new TrafficView(scene);

  function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();

  return {
    renderer, scene, camera, player, traffic,
    setFov(f) { camera.fov = f; camera.updateProjectionMatrix(); },
    /** Copy car and traffic state onto the meshes, turn the head by `look`, then draw. */
    render(car, trafficState, look) {
      player.sync(car);
      traffic.sync(trafficState);
      camera.rotation.y = Math.PI + look * 1.1;
      renderer.render(scene, camera);
    },
  };
}
