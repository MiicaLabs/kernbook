import { useGSAP } from "@gsap/react";
import gsap from "gsap";
import { CustomEase } from "gsap/CustomEase";

gsap.registerPlugin(useGSAP, CustomEase);

/** The curve tokens.css uses for its reveals, so GSAP motion matches the CSS one. */
export const EASE = CustomEase.create("kb-out", "0.2,0.7,0.2,1");

/** The app's animation preference (Settings, or the OS while it is on System), applied as a class on <html>. */
export const reducedMotion = () => document.documentElement.classList.contains("reduce-motion");

export { gsap, useGSAP };
