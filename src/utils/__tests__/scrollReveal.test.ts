import { REVEAL_READY, startScrollReveal } from "../scrollReveal";

type Callback = (entries: Partial<IntersectionObserverEntry>[]) => void;

let observers: {
  callback: Callback;
  options?: IntersectionObserverInit;
  observe: jest.Mock;
  unobserve: jest.Mock;
  disconnect: jest.Mock;
}[] = [];

function reducedMotion(matches: boolean) {
  window.matchMedia = jest.fn().mockReturnValue({ matches });
}

beforeEach(() => {
  observers = [];
  window.IntersectionObserver = jest.fn(
    (callback: Callback, options?: IntersectionObserverInit) => {
      const observer = {
        callback,
        options,
        observe: jest.fn(),
        unobserve: jest.fn(),
        disconnect: jest.fn(),
      };
      observers.push(observer);
      return observer;
    },
  ) as unknown as typeof IntersectionObserver;
  reducedMotion(false);
  document.body.innerHTML = `
    <div id="a" data-reveal="up"></div>
    <div id="b" data-reveal="left" data-revealed></div>
    <p id="c">Not animated</p>`;
});

afterEach(() => {
  document.documentElement.classList.remove(REVEAL_READY);
});

test("watches the elements still to reveal, and only then lets the CSS hide them (#285)", () => {
  const stop = startScrollReveal();
  const [observer] = observers;
  expect(observer.options).toEqual({ threshold: 0.1 });
  expect(observer.observe.mock.calls.map(([element]) => element.id)).toEqual([
    "a",
  ]);
  expect(document.documentElement).toHaveClass(REVEAL_READY);

  const a = document.querySelector<HTMLElement>("#a") as HTMLElement;
  observer.callback([{ target: a, isIntersecting: false }]);
  expect(a).not.toHaveAttribute("data-revealed");
  observer.callback([{ target: a, isIntersecting: true }]);
  expect(a).toHaveAttribute("data-revealed", "");
  expect(observer.unobserve).toHaveBeenCalledWith(a);

  stop();
  expect(observer.disconnect).toHaveBeenCalled();
  expect(document.documentElement).not.toHaveClass(REVEAL_READY);
});

test("picks up elements that client-side navigation adds", async () => {
  const stop = startScrollReveal();
  const [observer] = observers;
  const added = document.createElement("section");
  added.id = "later";
  added.dataset.reveal = "up";
  document.body.append(added);
  // MutationObserver callbacks run as a microtask.
  await Promise.resolve();
  expect(observer.observe).toHaveBeenCalledWith(added);
  stop();
});

test("leaves everything shown for people who ask for less motion", () => {
  reducedMotion(true);
  startScrollReveal()();
  expect(observers).toHaveLength(0);
  expect(document.documentElement).not.toHaveClass(REVEAL_READY);
});

test("leaves everything shown where there's no IntersectionObserver", () => {
  // @ts-expect-error: old browsers
  delete window.IntersectionObserver;
  startScrollReveal()();
  expect(document.documentElement).not.toHaveClass(REVEAL_READY);
});
