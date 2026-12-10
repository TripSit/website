import { useCallback, useEffect, useRef, useState } from "react";
import { BiChevronLeft, BiChevronRight } from "./icons";

export type Testimonial = Readonly<{ name: string; text: string }>;

// The homepage's testimonials (#285): a row that scrolls sideways and stops at each quote,
// one, two or three to a view, with buttons to page through it. It replaced the Swiper
// slider; the browser does the scrolling, so touch, trackpad and keyboard all work.
export default function Testimonials({
  quotes,
}: Readonly<{ quotes: readonly Testimonial[] }>) {
  const track = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const row = track.current;
    if (!row) return;
    // A pixel of slack, since scroll positions can be fractional.
    setEdges({
      start: row.scrollLeft <= 1,
      end: row.scrollLeft + row.clientWidth >= row.scrollWidth - 1,
    });
  }, []);

  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [measure]);

  const page = (direction: 1 | -1) => {
    const row = track.current;
    row?.scrollBy({ left: direction * row.clientWidth });
  };

  const button =
    "absolute top-[calc(50%-0.5rem)] -translate-y-1/2 cursor-pointer appearance-none p-2 text-[28px] leading-none text-violet transition [background:none] [border:none] hover:text-ink focus-visible:outline-2 focus-visible:outline-cyan aria-disabled:cursor-default aria-disabled:opacity-35 aria-disabled:hover:text-violet";

  return (
    <div className="relative px-12">
      <ul
        ref={track}
        aria-label="Testimonials"
        // No tabIndex: browsers let the keyboard reach a scrolling row with nothing focusable
        // in it, and scroll it with the arrow keys. The buttons page it too.
        onScroll={measure}
        className="m-0 flex list-none snap-x snap-mandatory scroll-smooth gap-6 overflow-x-auto p-0 pb-6 [scrollbar-color:var(--line)_transparent] [scrollbar-width:thin] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cyan motion-reduce:scroll-auto"
      >
        {quotes.map((quote) => (
          <li
            key={quote.name}
            className="flex w-full shrink-0 snap-start md:w-[calc((100%-1.5rem)/2)] xl:w-[calc((100%-3rem)/3)]"
          >
            <figure className="m-0 flex w-full flex-col rounded-2xl border-[1px] border-solid border-line bg-surface p-6">
              <blockquote className="m-0 flex-1 text-sm leading-relaxed text-mute">
                <span
                  aria-hidden
                  className="mb-2 block font-display text-4xl leading-none text-violet/60"
                >
                  &ldquo;
                </span>
                {quote.text}
              </blockquote>
              <figcaption className="mt-12">
                <p className="m-0 font-display font-semibold text-ink">
                  {quote.name}
                </p>
                <p className="m-0 text-xs uppercase tracking-widest text-mute">
                  Discord Member
                </p>
              </figcaption>
            </figure>
          </li>
        ))}
      </ul>
      <button
        type="button"
        aria-label="Previous testimonials"
        aria-disabled={edges.start}
        onClick={() => page(-1)}
        className={`${button} left-0`}
      >
        <BiChevronLeft />
      </button>
      <button
        type="button"
        aria-label="Next testimonials"
        aria-disabled={edges.end}
        onClick={() => page(1)}
        className={`${button} right-0`}
      >
        <BiChevronRight />
      </button>
    </div>
  );
}
