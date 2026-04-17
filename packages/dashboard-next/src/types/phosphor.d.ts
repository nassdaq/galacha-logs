// Phosphor icon types don't include className in strict @types/react@19
// builds. This augmentation adds it so every <Icon className="..."> in
// the codebase compiles without wrapping each icon in a <span>.
import "@phosphor-icons/react";

declare module "@phosphor-icons/react" {
  interface IconProps {
    className?: string;
  }
}
