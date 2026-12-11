import React, { useRef, useState } from "react";

interface GlassGlowCardProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
  glowColor?: string; // Color of the background spotlight
  borderColor?: string; // Color of the border spotlight
  glowRadius?: number; // Radius of background spotlight
  borderGlowRadius?: number; // Radius of border spotlight
}

export function GlassGlowCard({
  children,
  className = "",
  glowColor = "rgba(0, 210, 255, 0.08)",
  borderColor = "rgba(255, 255, 255, 0.15)",
  glowRadius = 350,
  borderGlowRadius = 130,
  ...props
}: GlassGlowCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState({ x: 0, y: 0 });
  const [isFocused, setIsFocused] = useState(false);

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!cardRef.current) return;
    const rect = cardRef.current.getBoundingClientRect();
    setCoords({
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (!cardRef.current || e.touches.length === 0) return;
    const rect = cardRef.current.getBoundingClientRect();
    setCoords({
      x: e.touches[0].clientX - rect.left,
      y: e.touches[0].clientY - rect.top,
    });
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMouseMove}
      onTouchMove={handleTouchMove}
      onMouseEnter={() => setIsFocused(true)}
      onMouseLeave={() => setIsFocused(false)}
      onTouchStart={() => setIsFocused(true)}
      onTouchEnd={() => setIsFocused(false)}
      className={`relative overflow-hidden rounded-2xl border border-white/10 bg-black/35 backdrop-blur-md shadow-[0_20px_50px_rgba(0,0,0,0.5)] transition-all duration-300 ${className}`}
      {...props}
    >
      {/* Background Spotlight Glow */}
      <div
        className="pointer-events-none absolute -inset-px transition-opacity duration-300 z-0"
        style={{
          opacity: isFocused ? 1 : 0,
          background: `radial-gradient(${glowRadius}px circle at ${coords.x}px ${coords.y}px, ${glowColor}, transparent 80%)`,
        }}
      />

      {/* Border Spotlight Glow */}
      <div
        className="pointer-events-none absolute -inset-px rounded-2xl transition-opacity duration-300 z-10"
        style={{
          opacity: isFocused ? 1 : 0,
          border: "1px solid transparent",
          background: `radial-gradient(${borderGlowRadius}px circle at ${coords.x}px ${coords.y}px, ${borderColor}, transparent 80%)`,
          WebkitMaskImage:
            "linear-gradient(black, black) content-box, linear-gradient(black, black)",
          WebkitMaskComposite: "xor",
          maskComposite: "exclude",
        }}
      />

      {/* Content wrapper */}
      <div className="relative z-20 h-full">{children}</div>
    </div>
  );
}
