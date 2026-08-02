import { SpatialMesh } from "./SpatialMesh";

function App() {
  return (
    <SpatialMesh
      src="/images/cat-mesh.glb"
      texture="/images/cat.jpeg"
      strength={0.12}
    />
  );
}

export default App;
