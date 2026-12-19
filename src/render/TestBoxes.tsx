import { world } from '../sim/world'
import { BodyMesh } from './BodyMesh'

export function TestBoxes() {
  return (
    <>
      {world.boxes.map((b, i) => (
        <BodyMesh key={i} body={b.body} size={b.size} color={b.color} />
      ))}
    </>
  )
}
