import { useEffect, useRef, type PointerEvent } from "react";
import { Button } from "~/components/ui/button";

type Point = { x: number; y: number };
type Stroke = { points: Point[] };

export function SignaturePad({ onChange }: { onChange: (strokesJson: string) => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const strokes = useRef<Stroke[]>([]);
  const current = useRef<Point[]>([]);
  const drawing = useRef(false);

  useEffect(() => {
    draw();
  }, []);

  function draw() {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }
    const ratio = window.devicePixelRatio || 1;
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    canvas.width = Math.floor(width * ratio);
    canvas.height = Math.floor(height * ratio);
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    context.strokeStyle = "#143531";
    context.lineWidth = 2;
    context.lineCap = "round";
    context.lineJoin = "round";
    for (const stroke of [...strokes.current, { points: current.current }]) {
      const [first, ...rest] = stroke.points;
      if (!first) {
        continue;
      }
      context.beginPath();
      context.moveTo(first.x * width, first.y * height);
      for (const point of rest) {
        context.lineTo(point.x * width, point.y * height);
      }
      context.stroke();
    }
  }

  function point(event: PointerEvent<HTMLCanvasElement>): Point {
    const canvas = canvasRef.current;
    if (!canvas) {
      return { x: 0, y: 0 };
    }
    const rect = canvas.getBoundingClientRect();
    const x = rect.width === 0 ? 0 : (event.clientX - rect.left) / rect.width;
    const y = rect.height === 0 ? 0 : (event.clientY - rect.top) / rect.height;
    return {
      x: Math.min(1, Math.max(0, Number(x.toFixed(4)))),
      y: Math.min(1, Math.max(0, Number(y.toFixed(4)))),
    };
  }

  function publish() {
    onChange(strokes.current.length === 0 ? "" : JSON.stringify(strokes.current));
  }

  return (
    <div className="flex flex-col gap-2">
      <canvas
        ref={canvasRef}
        className="h-32 w-full touch-none rounded-md border bg-white"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          drawing.current = true;
          current.current = [point(event)];
          draw();
        }}
        onPointerMove={(event) => {
          if (!drawing.current) {
            return;
          }
          current.current.push(point(event));
          draw();
        }}
        onPointerUp={(event) => {
          if (!drawing.current) {
            return;
          }
          drawing.current = false;
          current.current.push(point(event));
          if (current.current.length >= 2) {
            strokes.current.push({ points: current.current });
          }
          current.current = [];
          publish();
          draw();
        }}
      />
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          strokes.current = [];
          current.current = [];
          publish();
          draw();
        }}
      >
        Clear signature
      </Button>
    </div>
  );
}
