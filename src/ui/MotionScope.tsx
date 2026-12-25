/** The animation library's settings, for the screens that use it. Loaded with them, so Home doesn't wait for it. */
import type { ReactNode } from "react";
import { MotionConfig } from "motion/react";
export const MotionScope = ({ children }: { children: ReactNode }) => <MotionConfig reducedMotion="user" transition={{ type: "spring", bounce: 0, duration: 0.28 }}>{children}</MotionConfig>;
