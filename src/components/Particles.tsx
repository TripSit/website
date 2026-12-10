import React, { useEffect, useState } from "react";
import { TypeProp } from "particles-bg";
import Proton from "proton-engine";
import dynamic from "next/dynamic";
import MenuButton from "./MenuButton";
import { usePrefersReducedMotion } from "../utils/usePrefersReducedMotion";
import { palettes, useTheme, type Theme } from "../utils/theme";

const ParticlesBg = dynamic(() => import("particles-bg"), {
  ssr: false,
});

export const items = [
  {
    key: "lines",
    label: "Tiny Tracers",
  },
  {
    key: "thick",
    label: "Thick Tracers",
  },
  {
    key: "cobweb",
    label: "Connections",
  },
  {
    key: "tadpole",
    label: "Tadpoles",
  },
  {
    key: "circle",
    label: "Circles",
  },
  {
    key: "color",
    label: "Colorful",
  },
  {
    key: "ball",
    label: "Balls",
  },
  {
    key: "polygon",
    label: "Polygons",
  },
  {
    key: "square",
    label: "Squares",
  },
  {
    key: "fountain",
    label: "Fountain",
  },
] as {
  key: string;
  label: string;
}[];

export const particleEffects = [
  { type: "lines" }, // Small trailers
  { type: "thick" }, // Large trails
  { type: "cobweb" },
  { type: "tadpole" },
  { type: "circle" },
  { type: "color" },
  { type: "ball" },
  { type: "polygon" },
  { type: "square" },
  { type: "fountain" },
] as {
  type: TypeProp;
  num?: number;
}[];

// The colour particles-bg is given, to suit the theme (#76). Ball, Lines and Thick paint over
// the canvas every frame to leave trails, in white or black unless told otherwise, so they're
// given the page's own colour. Cobweb's and Tadpole's lines are dark or light grey by default,
// so each theme gets one that shows on it. The other effects pick from their own bright colours.
export function effectColour(type: TypeProp, theme: Theme): string | undefined {
  const colours = palettes[theme];
  switch (type) {
    case "ball":
    case "lines":
    case "thick":
      return colours.night;
    case "cobweb":
      return theme === "light" ? colours.ink : "#FFFFFF";
    case "tadpole":
      return theme === "light" ? colours.mute : undefined;
    default:
      return undefined;
  }
}

// particles-bg's engine (Proton) moves everything on by a fixed 1/60 s each animation frame.
// These effects are hectic at that pace (#7), so they run at half speed: the same effect in
// slow motion, since movement, how often particles appear and how long they last all scale.
const FRAME_STEP = 0.0167;
const SLOWED = new Set<TypeProp>([
  "color",
  "ball",
  "polygon",
  "square",
  "fountain",
]);

export function frameStep(type: TypeProp): number {
  return SLOWED.has(type) ? FRAME_STEP / 2 : FRAME_STEP;
}

// The animation only shows through the transparent hero; every section below it has its own
// background. So the picker is offered while the hero still fills a good part of the screen:
// the root's bottom 40% is left out, and the picker goes once the hero has scrolled above it.
function useHeroInView(): boolean {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const hero = document.getElementById("hero");
    if (!hero || typeof IntersectionObserver === "undefined") {
      return undefined;
    }
    const observer = new IntersectionObserver(
      ([entry]) => setInView(entry.isIntersecting),
      { rootMargin: "0px 0px -40% 0px" },
    );
    observer.observe(hero);
    return () => observer.disconnect();
  }, []);
  return inView;
}

export default function Particles() {
  // The first effect is "cobweb".
  const [effect, setEffect] = useState({
    type: "cobweb",
  } as {
    type: TypeProp;
    num?: number;
  });

  // Handle the button click
  const changeEffect = (selection: { type: TypeProp; num?: number }) => {
    setEffect(selection);
  };

  const theme = useTheme() ?? "dark";
  const reducedMotion = usePrefersReducedMotion();
  const heroInView = useHeroInView();
  const current =
    items.find((item) => item.key === effect.type)?.label ?? effect.type;

  // The step is read on every frame, so the current effect changes speed straight away.
  useEffect(() => {
    Proton.DEFAULT_INTERVAL = frameStep(effect.type);
    return () => {
      Proton.DEFAULT_INTERVAL = FRAME_STEP;
    };
  }, [effect.type]);

  // No moving background, and so no picker for it, for someone who asked for reduced motion.
  if (reducedMotion) {
    return null;
  }

  return (
    <div>
      {/* The effect reads its colour when it starts, so a change of theme starts it again. */}
      <ParticlesBg
        key={theme}
        {...effect}
        color={effectColour(effect.type, theme)}
        bg={true}
      />
      {/* Background-animation picker (#216), pinned to the corner of the screen so it's on the
        first screen on phones too. It shows while the hero is in view, and Ghost fades it out
        with the hero when the visitor is idle (it targets this id). */}
      <div
        id="animationButton"
        className={`fixed bottom-5 right-5 z-40${heroInView ? "" : " invisible"}`}
      >
        <MenuButton
          label={`Background: ${current}`}
          aria-label="Background animation"
          items={items}
          selectedKey={effect.type}
          onAction={(key) => {
            const effectProps = particleEffects.find((e) => e.type === key);
            if (effectProps) changeEffect(effectProps);
          }}
          className="appearance-none [font:inherit] inline-flex cursor-pointer items-center gap-2 rounded-full border-[1px] border-solid border-line bg-surface/80 px-6 py-2 text-sm text-mute shadow-[0_1rem_3rem_rgba(0,0,0,0.175)] shadow-night/60 backdrop-blur transition hover:border-cyan hover:text-cyan focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan"
          menuClassName="absolute bottom-full right-0 z-20 mb-2 flex w-48 flex-col rounded-2xl border-[1px] border-solid border-line bg-surface p-1 shadow-2xl shadow-night/60"
          itemClassName="appearance-none [background:none] [border:none] [font:inherit] flex w-full cursor-pointer items-center justify-between rounded-lg px-4 py-2 text-left text-sm text-ink transition hover:bg-violet/15 hover:text-cyan focus-visible:bg-violet/15 focus-visible:text-cyan focus-visible:outline-none aria-checked:text-cyan"
        />
      </div>
    </div>
  );
}
