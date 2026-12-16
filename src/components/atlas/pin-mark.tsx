import type { PinIcon } from "@/lib/atlas/types";

export const PIN_ICONS: { id: PinIcon; label: string }[] = [
  { id: "church", label: "Church" },
  { id: "store", label: "Business" },
  { id: "school", label: "School" },
  { id: "home", label: "Home" },
  { id: "pin", label: "Pin" },
  { id: "star", label: "Star" },
  { id: "dot", label: "Dot" },
];

export function iconForName(name: string, chosen?: PinIcon): PinIcon {
  if (chosen) return chosen;
  const text = name.toLowerCase();
  if (/church|parish|chapel|ministry|worship/.test(text)) return "church";
  if (/school|academy|college|campus/.test(text)) return "school";
  if (/store|retail|office|depot|business/.test(text)) return "store";
  if (/home|house/.test(text)) return "home";
  return "pin";
}

export function colorForName(name: string, chosen?: string): string {
  if (chosen) return chosen;
  const text = name.toLowerCase();
  if (/church|parish|chapel|ministry|worship/.test(text)) return "#6b3f73";
  if (/store|retail|office|depot/.test(text)) return "#0e6b68";
  if (/school|academy|college/.test(text)) return "#2f5e9e";
  return "#a33b4a";
}

export function PinMark({ icon, color, size }: { icon: PinIcon; color: string; size: number }) {
  const s = size / 16;
  return (
    <g transform={`scale(${s})`}>
      <circle r={8.2} fill="#fff" />
      {icon === "dot" ? <circle r={5.2} fill={color} /> : null}
      {icon === "pin" ? (
        <path
          fill={color}
          d="M0-6.2c2.6 0 4.4 1.9 4.4 4.3 0 2.6-4.4 8-4.4 8S-4.4.7-4.4-1.9C-4.4-4.3-2.6-6.2 0-6.2z"
        />
      ) : null}
      {icon === "pin" ? <circle r={1.7} cy={-1.8} fill="#fff" /> : null}
      {icon === "church" ? (
        <path
          fill={color}
          d="M-.7-7h1.4v1.6H2.4v1.4H.7v.6H3.6V6H-3.6V-3.4H-.7V-4H-2.4V-5.4H-.7z"
        />
      ) : null}
      {icon === "store" ? (
        <path
          fill={color}
          d="M-5.2-.2  -4-3.2h8L5.2-.2l-1.6 1.5L2-.2 1 1.4 0-.2-1 1.4-2-.2-3.6 1.3zM-3.4 1.6V6h2.2V3.2h2.4V6H3.4V1.6z"
        />
      ) : null}
      {icon === "school" ? (
        <path
          fill={color}
          d="M0-6 6-3 0 0-6-3zM-4.2.2V4.6h2.2V1.4h4V4.6H4.2V.2L0 2.4z"
        />
      ) : null}
      {icon === "home" ? (
        <path fill={color} d="M0-6 6.2 0H4.2V6H1.2V2.4h-2.4V6H-4.2V0H-6.2z" />
      ) : null}
      {icon === "star" ? (
        <path
          fill={color}
          d="M0-6.4 1.7-2.2 6.2-1.6 3 1.6 3.8 6.2 0 4-3.8 6.2-3 1.6-6.2-1.6-1.7-2.2z"
        />
      ) : null}
    </g>
  );
}
