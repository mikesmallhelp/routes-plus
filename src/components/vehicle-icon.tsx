import { Bus, Footprints } from "lucide-react";

interface VehicleIconProps {
  mode: string;
  className?: string;
}

function RailRight({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <path d="M3 16V7a2 2 0 0 1 2-2h11l5 5v6H3Z" />
      <path d="M15 5v5h5" />
      <path d="M6 9h3v4H6zM11 9h3v4h-3z" />
      <path d="M3 19h18M7 16v3M17 16v3" />
    </svg>
  );
}

function TramRight({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <path d="M8 3h8M12 3v3" />
      <path d="M3 16V8a2 2 0 0 1 2-2h12l4 4v6H3Z" />
      <path d="M6 9h4v4H6zM12 9h4v4h-4z" />
      <path d="M7 19h.01M17 19h.01" />
    </svg>
  );
}

function MetroRight({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <path d="M3 17V8a2 2 0 0 1 2-2h12l4 4v7" />
      <path d="M17 6v4h4" />
      <path d="M6 9h3v4H6zM11 9h3v4h-3z" />
      <path d="M3 17h18M6 20h.01M18 20h.01M8 17v3M16 17v3" />
    </svg>
  );
}

function FerryRight({ className }: { className: string }) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="2"
      viewBox="0 0 24 24"
    >
      <path d="M3 15h15l3-4H7L5 8H3v7Z" />
      <path d="M7 8V5h5v3" />
      <path d="M2 19c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0" />
    </svg>
  );
}

export function VehicleIcon({ mode, className = "size-4 shrink-0" }: VehicleIconProps) {
  switch (mode) {
    case "WALK":
      return <Footprints aria-hidden="true" className={`${className} rotate-90`} />;
    case "BUS":
      return <Bus aria-hidden="true" className={className} />;
    case "RAIL":
      return <RailRight className={className} />;
    case "TRAM":
      return <TramRight className={className} />;
    case "SUBWAY":
      return <MetroRight className={className} />;
    case "FERRY":
      return <FerryRight className={className} />;
    default:
      return <Bus aria-hidden="true" className={className} />;
  }
}
