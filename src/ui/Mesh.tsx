/** Soft mesh-gradient background: four blurred colour fields drifting slowly (transform only). */
export function Mesh({ still = false }: { still?: boolean }) {
  return <div className="mesh" aria-hidden="true" style={still ? { ["--still" as any]: 1 } : undefined} data-still={still || undefined}><i /><i /><i /><i /></div>;
}
