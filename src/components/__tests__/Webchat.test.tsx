import { render } from "@testing-library/react";
import type { ComponentType } from "react";
import dynamic from "next/dynamic";
import type { Props as WidgetBotProps } from "@widgetbot/react-embed";
import "@/components/Webchat";

const mockEmbed = jest.fn((props: WidgetBotProps) => (
  <section aria-label="Chat widget" data-username={props.username} />
));
jest.mock("@widgetbot/react-embed", () => ({
  __esModule: true,
  default: (props: WidgetBotProps) => mockEmbed(props),
}));
jest.mock("next/dynamic", () => jest.fn(() => () => null));

// The browser-only chunk Webchat hands to next/dynamic.
async function loadWidget() {
  const [loader] = jest.mocked(dynamic).mock.calls[0] as unknown as [
    () => Promise<{ default: ComponentType<WidgetBotProps> }>,
  ];
  return (await loader()).default;
}

afterAll(() => sessionStorage.clear());

test("signs the visitor in as a generated guest", async () => {
  const Widget = await loadWidget();
  render(<Widget server="1" channel="2" />);
  expect(mockEmbed).toHaveBeenLastCalledWith({
    server: "1",
    channel: "2",
    username: expect.stringMatching(/^[A-Z][a-z]+[A-Z][a-z]+\d{2}$/),
    avatar: expect.stringMatching(
      /^http:\/\/localhost\/assets\/img\/webchat\/[a-z]+-[a-z]+\.png$/,
    ),
  });
});

test("keeps the guest for the rest of the visit", async () => {
  const Widget = await loadWidget();
  const { unmount } = render(<Widget server="1" />);
  const [{ username, avatar }] = mockEmbed.mock.lastCall ?? [{}];
  expect(username).toEqual(expect.any(String));
  unmount();
  render(<Widget server="1" />);
  expect(mockEmbed).toHaveBeenLastCalledWith(
    expect.objectContaining({ username, avatar }),
  );
  expect(sessionStorage.getItem("tripsit:webchat-guest")).toContain(username);
});
