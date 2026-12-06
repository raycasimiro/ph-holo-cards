import {
  DRACO_GLTF_CONFIG,
  DRACOLoader,
} from "three/addons/loaders/DRACOLoader.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const dracoLoader = new DRACOLoader()
  .setDecoderPath(DRACO_GLTF_CONFIG)
  .setWorkerLimit(2);

export const cardModelLoader = new GLTFLoader().setDRACOLoader(dracoLoader);
