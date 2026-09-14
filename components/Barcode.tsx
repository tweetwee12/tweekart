import { encodeCode128 } from "@/lib/barcode";

/**
 * A Code 128 barcode as inline SVG.
 *
 * Sized in modules via the viewBox and stretched with `preserveAspectRatio="none"`,
 * so the caller controls the printed width in CSS and the bars stay exactly
 * proportional at any DPI. `shape-rendering="crispEdges"` stops the renderer
 * anti-aliasing bar edges into grey — which is what makes a printed barcode
 * fail to scan.
 */
export function Barcode({
  value,
  height = 44,
  className
}: {
  value: string;
  height?: number;
  className?: string;
}) {
  const code = encodeCode128(value);
  if (!code) return null;

  let x = 0;
  const bars: Array<{ x: number; width: number }> = [];
  for (const el of code.elements) {
    if (el.bar) bars.push({ x, width: el.width });
    x += el.width;
  }

  return (
    <svg
      viewBox={`0 0 ${code.modules} 100`}
      preserveAspectRatio="none"
      role="img"
      aria-label={`Barcode ${code.value}`}
      shapeRendering="crispEdges"
      style={{ height, width: "100%", display: "block" }}
      className={className}
    >
      <rect x={0} y={0} width={code.modules} height={100} fill="#fff" />
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={0} width={b.width} height={100} fill="#000" />
      ))}
    </svg>
  );
}
