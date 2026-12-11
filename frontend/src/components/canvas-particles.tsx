import React, { useEffect, useRef } from "react";

export interface ParticleConfig {
  particleCount: number; // Controls grid density (e.g. 20-50 width)
  minRadius: number; // Base sphere radius
  maxRadius: number; // Scale factor
  speed: number; // Wave speed
  color: string; // Primary sphere highlight color
  lineColor: string; // Base sphere shadow color
  maxDistance: number; // Wave amplitude
  connectParticles: boolean; // Simulates secondary ripple waves
  connectMouse: boolean; // Interactive cursor ripples
  interactionType: "none" | "repel" | "attract" | "grab";
  interactionRadius: number;
}

interface CanvasParticlesProps {
  config: ParticleConfig;
}

export function CanvasParticles({ config }: CanvasParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const requestRef = useRef<number | null>(null);
  const mouseRef = useRef<{ x: number | null; y: number | null; rx: number; ry: number }>({
    x: null,
    y: null,
    rx: 0,
    ry: 0,
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let time = 0;

    // 3D Camera & Grid parameters
    const focalLength = 400;
    const gridCols = Math.max(15, Math.min(50, Math.floor(Math.sqrt(config.particleCount) * 2.5)));
    const gridRows = gridCols;

    const resizeCanvas = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };

    const draw = () => {
      if (!ctx || !canvas) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      const mouse = mouseRef.current;
      const speed = config.speed * 0.02;
      time += speed;

      // Center of perspective projection
      const centerX = canvas.width / 2;
      const centerY = canvas.height / 2;

      // Mouse-driven camera tilt (lerped for smoothness)
      if (mouse.x !== null && mouse.y !== null) {
        const targetRx = ((mouse.x - centerX) / centerX) * 0.3;
        const targetRy = ((mouse.y - centerY) / centerY) * 0.3;
        mouse.rx += (targetRx - mouse.rx) * 0.05;
        mouse.ry += (targetRy - mouse.ry) * 0.05;
      } else {
        mouse.rx += (0 - mouse.rx) * 0.02;
        mouse.ry += (0 - mouse.ry) * 0.02;
      }

      // Generate and project grid points
      const points: Array<{
        projX: number;
        projY: number;
        projRadius: number;
        z3d: number;
        color: string;
      }> = [];

      const colSpacing = (canvas.width * 1.2) / gridCols;
      const rowSpacing = (canvas.height * 1.2) / gridRows;

      for (let c = 0; c < gridCols; c++) {
        for (let r = 0; r < gridRows; r++) {
          // 3D Position in space centered around origin
          const x3d = (c - gridCols / 2) * colSpacing;
          const z3d_base = (r - gridRows / 2) * rowSpacing;

          // Undulating wave heights (y3d) based on sine/cosine combinations
          // Distance from center of grid
          const dx = c - gridCols / 2;
          const dz = r - gridRows / 2;
          const distFromCenter = Math.sqrt(dx * dx + dz * dz);

          // Wave height formula
          let y3d = Math.sin(distFromCenter * 0.2 - time * 2) * config.maxDistance;

          // Mouse wave interference / ripples
          if (mouse.x !== null && mouse.y !== null && config.connectMouse) {
            // Project screen coordinates back to grid coords roughly
            const mxGrid = ((mouse.x - centerX) / colSpacing) * 1.5;
            const mzGrid = ((mouse.y - centerY) / rowSpacing) * 1.5;
            const distToMouse = Math.sqrt(
              (dx - mxGrid) * (dx - mxGrid) + (dz - mzGrid) * (dz - mzGrid),
            );

            if (distToMouse < 15) {
              const mouseRipple = Math.sin(distToMouse * 0.5 - time * 3) * config.maxDistance * 0.7;
              y3d += mouseRipple;
            }
          }

          // Apply camera rotation around X and Y axes
          // Rotate Y axis (tilt left/right)
          const rotX = x3d * Math.cos(mouse.rx) - z3d_base * Math.sin(mouse.rx);
          let rotZ = x3d * Math.sin(mouse.rx) + z3d_base * Math.cos(mouse.rx);

          // Rotate X axis (tilt up/down)
          const rotY = y3d * Math.cos(mouse.ry) - rotZ * Math.sin(mouse.ry);
          rotZ = y3d * Math.sin(mouse.ry) + rotZ * Math.cos(mouse.ry);

          // Adjust camera distance offset
          const zCameraOffset = rotZ + 600;

          if (zCameraOffset > 50) {
            const scale = focalLength / zCameraOffset;
            const projX = centerX + rotX * scale;
            const projY = centerY + rotY * scale + 80; // slightly lower visual balance

            // Base radius scaled by perspective depth
            const projRadius = Math.max(0.5, config.minRadius * scale * 4);

            points.push({
              projX,
              projY,
              projRadius,
              z3d: zCameraOffset,
              color: config.color,
            });
          }
        }
      }

      // Depth Sort (Painter's Algorithm): draw back points first, so front ones overlap
      points.sort((a, b) => b.z3d - a.z3d);

      // Render 3D Spheres with Radial Glows
      for (const p of points) {
        const { projX, projY, projRadius } = p;

        if (
          projX + projRadius < 0 ||
          projX - projRadius > canvas.width ||
          projY + projRadius < 0 ||
          projY - projRadius > canvas.height
        ) {
          continue;
        }

        // Draw Spherical Radial Gradient
        ctx.beginPath();
        ctx.arc(projX, projY, projRadius, 0, Math.PI * 2);

        // Highlight center offset (simulating light source from top-left)
        const highlightX = projX - projRadius * 0.3;
        const highlightY = projY - projRadius * 0.3;
        const highlightRadius = projRadius * 0.1;

        const gradient = ctx.createRadialGradient(
          highlightX,
          highlightY,
          highlightRadius,
          projX,
          projY,
          projRadius,
        );

        // Gradient color stops (inner highlight to outer shadow)
        gradient.addColorStop(0, "#ffffff"); // Specular highlight
        gradient.addColorStop(0.2, config.color); // Mid-tone
        gradient.addColorStop(0.8, config.lineColor); // Shadow / Dark tone
        gradient.addColorStop(1, "rgba(0,0,0,0.85)"); // Ambient occlusion border

        ctx.fillStyle = gradient;
        ctx.fill();

        // Optional secondary aura/glow
        if (config.connectParticles && projRadius > 3) {
          ctx.beginPath();
          ctx.arc(projX, projY, projRadius * 1.5, 0, Math.PI * 2);
          ctx.fillStyle = convertHexToRGBA(config.color, 0.08);
          ctx.fill();
        }
      }

      requestRef.current = requestAnimationFrame(draw);
    };

    // Helper to convert hex to rgba
    const convertHexToRGBA = (hex: string, alpha: number) => {
      const cleanHex = hex.replace("#", "");
      let r = 0,
        g = 210,
        b = 255;
      if (cleanHex.length === 6) {
        r = parseInt(cleanHex.substring(0, 2), 16);
        g = parseInt(cleanHex.substring(2, 4), 16);
        b = parseInt(cleanHex.substring(4, 6), 16);
      }
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    };

    window.addEventListener("resize", resizeCanvas);
    resizeCanvas();
    draw();

    const handleMouseMove = (e: MouseEvent) => {
      mouseRef.current.x = e.clientX;
      mouseRef.current.y = e.clientY;
    };

    const handleMouseLeave = () => {
      mouseRef.current.x = null;
      mouseRef.current.y = null;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length > 0) {
        mouseRef.current.x = e.touches[0].clientX;
        mouseRef.current.y = e.touches[0].clientY;
      }
    };

    const handleTouchEnd = () => {
      mouseRef.current.x = null;
      mouseRef.current.y = null;
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseleave", handleMouseLeave);
    window.addEventListener("touchmove", handleTouchMove);
    window.addEventListener("touchend", handleTouchEnd);

    return () => {
      window.removeEventListener("resize", resizeCanvas);
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseleave", handleMouseLeave);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [config]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute top-0 left-0 w-full h-full pointer-events-none z-0"
    />
  );
}
