import { useMemo, useState, type ChangeEvent } from "react";
import dynamic from "next/dynamic";
import type { ApexAxisChartSeries, ApexOptions } from "apexcharts";
import { solidButton } from "../buttonClasses";
import { cardClass, fieldClass } from "./CalculatorPage";
import {
  calculateLevels,
  formatDuration,
  keepDecimal,
  keepDigits,
  MAX_LEVEL,
  totalXpForLevel,
  type StartFrom,
  type XpAmount,
} from "./levelData";
import { palettes, usePalette, type Palette } from "../../utils/theme";

// ApexCharts needs the browser, so it only loads there.
const ReactApexChart = dynamic(() => import("react-apexcharts"), {
  ssr: false,
});

const wholeNumber = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});
const compact = new Intl.NumberFormat("en-US", { notation: "compact" });

// The chart shows levels 0 to 100, or further when a marked level is higher.
// A multiple of 10 keeps the axis ticks on whole levels.
export function chartLevels(currentLevel: number, desiredLevel: number) {
  const highest = Math.max(100, currentLevel, desiredLevel);
  return Math.min(MAX_LEVEL, Math.ceil(highest / 10) * 10);
}

function marker(level: number, text: string, colour: string, colours: Palette) {
  return {
    x: level,
    y: totalXpForLevel(level),
    marker: {
      size: 6,
      fillColor: colour,
      strokeColor: colours.night,
      strokeWidth: 2,
    },
    label: {
      text,
      borderColor: colour,
      style: { background: colour, color: colours.night, fontWeight: 600 },
    },
  };
}

// The site's colours for the theme being shown (src/utils/theme.ts): the chart needs them as
// values.
export function levelChart(
  currentLevel: number,
  desiredLevel: number,
  colours: Palette = palettes.dark,
): { series: ApexAxisChartSeries; options: ApexOptions } {
  const levels = chartLevels(currentLevel, desiredLevel);
  // Level 0 is off the chart, and 0 also means "no level entered".
  const points = [
    ...(currentLevel > 0
      ? [marker(currentLevel, `Now: ${currentLevel}`, colours.cyan, colours)]
      : []),
    ...(desiredLevel > 0
      ? [marker(desiredLevel, `Goal: ${desiredLevel}`, colours.amber, colours)]
      : []),
  ];
  return {
    series: [
      {
        name: "Total XP",
        data: Array.from({ length: levels + 1 }, (_, level) => [
          level,
          totalXpForLevel(level),
        ]),
      },
    ],
    options: {
      chart: {
        background: "transparent",
        foreColor: colours.mute,
        fontFamily: "inherit",
        toolbar: { show: false },
        zoom: { enabled: false },
        animations: { enabled: false },
      },
      theme: { mode: colours === palettes.light ? "light" : "dark" },
      colors: [colours.violet],
      stroke: { curve: "straight", width: 3 },
      dataLabels: { enabled: false },
      legend: { show: false },
      grid: { borderColor: colours.line },
      annotations: { points },
      // Fewer level ticks on a phone, so the labels don't crowd
      responsive: [{ breakpoint: 640, options: { xaxis: { tickAmount: 5 } } }],
      xaxis: {
        type: "numeric",
        min: 0,
        max: levels,
        tickAmount: 10,
        title: { text: "Level" },
        tooltip: { enabled: false },
        labels: {
          rotate: 0,
          formatter: (value) => wholeNumber.format(Number(value)),
        },
      },
      yaxis: {
        title: { text: "Total XP" },
        labels: { formatter: (value) => compact.format(value) },
      },
      tooltip: {
        theme: "dark",
        x: { formatter: (value) => `Level ${value}` },
        // null is a gap in the data, which this chart doesn't have
        y: {
          formatter: (value) =>
            value === null ? "" : `${wholeNumber.format(value)} XP`,
        },
      },
    },
  };
}

function XpCard({
  title,
  label,
  amount,
}: Readonly<{ title: string; label: string; amount: XpAmount }>) {
  return (
    <section className={cardClass} aria-label={title}>
      <h2 className="mb-0 mt-0 font-display text-xl font-semibold text-ink">
        {title}
      </h2>
      <p className="mb-0 mt-2 break-words text-2xl font-semibold text-cyan md:text-3xl">
        <output aria-label={`XP ${label}`}>
          {wholeNumber.format(amount.xp)}
        </output>{" "}
        XP
      </p>
      <p className="mb-0 mt-4 text-base leading-relaxed text-mute">
        <strong className="text-ink">If you chat:</strong> about{" "}
        <output aria-label={`Messages ${label}`} className="text-ink">
          {wholeNumber.format(amount.messages)}
        </output>{" "}
        messages, so at least{" "}
        <output aria-label={`Chat time ${label}`} className="text-ink">
          {formatDuration(amount.messages)}
        </output>{" "}
        of chatting
      </p>
      <p className="mb-0 mt-2 text-base leading-relaxed text-mute">
        <strong className="text-ink">In voice chat:</strong> about{" "}
        <output aria-label={`Voice time ${label}`} className="text-ink">
          {formatDuration(amount.voiceMinutes)}
        </output>
      </p>
    </section>
  );
}

const MODES: { value: StartFrom; label: string }[] = [
  { value: "level", label: "My level" },
  { value: "activity", label: "My messages and voice time" },
];

// Room for a million messages or hours
const wideFieldClass = fieldClass.replace("w-24", "w-32");

const toggleClass =
  "rounded-full border-[1px] border-solid px-6 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cyan";

export default function LevelCalculator() {
  const [startFrom, setStartFrom] = useState<StartFrom>("level");
  const [currentLevel, setCurrentLevel] = useState("");
  const [levelXp, setLevelXp] = useState("");
  const [messages, setMessages] = useState("");
  const [voiceHours, setVoiceHours] = useState("");
  const [desiredLevel, setDesiredLevel] = useState("");

  const result = calculateLevels({
    startFrom,
    currentLevel,
    levelXp,
    messages,
    voiceHours,
    desiredLevel,
  });
  const colours = usePalette();
  // A new options object redraws the chart, so only make one when a marker moves or the
  // theme changes.
  const chart = useMemo(
    () => levelChart(result.currentLevel, result.desiredLevel, colours),
    [result.currentLevel, result.desiredLevel, colours],
  );

  function typed(
    setter: (value: string) => void,
    filter: (text: string) => string,
  ) {
    return (event: ChangeEvent<HTMLInputElement>) =>
      setter(filter(event.target.value));
  }
  const levelFilter = (text: string) => keepDigits(text, 4);
  // The most XP in one level is about 5 million (level 1000)
  const xpFilter = (text: string) => keepDigits(text, 7);

  return (
    <div className="grid gap-6">
      <div className={`${cardClass} flex flex-col gap-6 text-lg text-ink`}>
        {/* The visible "Start from:" names the group. It used to be a span beside an
            aria-label that said something else ("Work out your XP from"), so a voice command
            using the words on screen didn't match. The base styles (src/styles/base.css) give
            every legend Bootstrap's old look (full width, large, floated); the inline style
            keeps this one a small label on the buttons' line. A floated legend lays out as an
            ordinary flex item. */}
        <fieldset className="flex flex-wrap items-center gap-2">
          <legend
            className="text-mute"
            style={{
              float: "left",
              width: "auto",
              margin: 0,
              padding: 0,
              fontSize: "0.875rem",
              lineHeight: "1.25rem",
            }}
          >
            Start from:
          </legend>
          {MODES.map((mode) => {
            const pressed = startFrom === mode.value;
            return (
              <button
                key={mode.value}
                type="button"
                aria-pressed={pressed}
                className={
                  pressed
                    ? `${toggleClass} ${solidButton} border-cyan bg-cyan`
                    : `${toggleClass} border-line bg-transparent text-ink hover:border-cyan`
                }
                onClick={() => setStartFrom(mode.value)}
              >
                {mode.label}
              </button>
            );
          })}
        </fieldset>

        {startFrom === "level" ? (
          <div>
            <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-3">
              <span>I&apos;m level</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="0"
                aria-label="Your current level"
                className={fieldClass}
                value={currentLevel}
                onChange={typed(setCurrentLevel, levelFilter)}
              />
              <span>with</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="0"
                aria-label="XP already earned in this level"
                className={wideFieldClass}
                value={levelXp}
                onChange={typed(setLevelXp, xpFilter)}
              />
              <span>XP towards the next one.</span>
            </p>
            <p className="mb-0 mt-2 text-sm text-mute">
              Use <code className="text-cyan">/levels</code> in the TripSit
              Discord to see your level and XP. Leave the XP at 0 if you&apos;re
              not sure.
            </p>
          </div>
        ) : (
          <div>
            <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-3">
              <span>I&apos;ve sent</span>
              <input
                type="text"
                inputMode="numeric"
                placeholder="0"
                aria-label="Messages sent"
                className={wideFieldClass}
                value={messages}
                onChange={typed(setMessages, (text) => keepDigits(text, 7))}
              />
              <span>messages and spent</span>
              <input
                type="text"
                inputMode="decimal"
                placeholder="0"
                aria-label="Hours in voice chat"
                className={wideFieldClass}
                value={voiceHours}
                onChange={typed(setVoiceHours, (text) => keepDecimal(text, 9))}
              />
              <span>hours in voice chat.</span>
            </p>
            {result.estimate && (
              <p className="mb-0 mt-2 text-sm text-mute">
                That&apos;s about{" "}
                <output aria-label="Estimated XP so far" className="text-ink">
                  {wholeNumber.format(result.estimate.xp)}
                </output>{" "}
                XP, which is level{" "}
                <output
                  aria-label="Estimated current level"
                  className="text-ink"
                >
                  {result.estimate.level}
                </output>
                .
              </p>
            )}
          </div>
        )}

        <p className="m-0 flex flex-wrap items-center gap-x-2 gap-y-3">
          <span>I want to reach level</span>
          <input
            type="text"
            inputMode="numeric"
            placeholder="0"
            aria-label="Level you want to reach"
            className={fieldClass}
            value={desiredLevel}
            onChange={typed(setDesiredLevel, levelFilter)}
          />
        </p>

        {result.warning && (
          <p
            role="alert"
            className="m-0 rounded-xl border-[1px] border-solid border-amber/50 bg-amber/10 px-6 py-4 text-base text-ink"
          >
            {result.warning}
          </p>
        )}
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <XpCard
          title="Still needed"
          label="still needed"
          amount={result.left}
        />
        <XpCard
          title="Total from level 0"
          label="in total"
          amount={result.total}
        />
      </div>

      <section className={cardClass} aria-label="XP chart">
        <h2 className="mb-0 mt-0 font-display text-xl font-semibold text-ink">
          Total XP for each level
        </h2>
        <p className="mb-0 mt-2 text-sm text-mute">
          Your current level and the one you want are marked on the line.
        </p>
        <div className="mt-6 h-[320px]">
          <ReactApexChart
            type="line"
            height={320}
            width="100%"
            series={chart.series}
            options={chart.options}
          />
        </div>
      </section>
    </div>
  );
}
