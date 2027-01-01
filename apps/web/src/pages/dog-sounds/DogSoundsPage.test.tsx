import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DogSoundsPage from "./DogSoundsPage";
import catalog from "./dogSoundCatalog.json";

vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));

describe("DogSoundsPage", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("lists every sound across the recording tabs", () => {
        const { container } = render(<DogSoundsPage />);
        const listed = screen.getAllByRole("tab").flatMap((tab) => {
            fireEvent.click(tab);
            expect(tab.getAttribute("aria-selected")).toBe("true");
            return Array.from(
                container.querySelectorAll<HTMLElement>("[data-sound]"),
                (row) => row.dataset.sound,
            );
        });
        expect(listed).toEqual(catalog.map((sound) => sound.id));
    });

    it("moves between recordings with the arrow keys", () => {
        render(<DogSoundsPage />);
        const [first, second] = screen.getAllByRole("tab");
        fireEvent.keyDown(first, { key: "ArrowRight" });
        expect(second.getAttribute("aria-selected")).toBe("true");
        expect(document.activeElement).toBe(second);
    });

    it("stops the sound when another recording is chosen", () => {
        const pause = vi.fn();
        class FakeAudio {
            onended: (() => void) | null = null;
            canPlayType = () => "probably";
            play = () => Promise.resolve();
            pause = pause;
        }
        vi.stubGlobal("Audio", FakeAudio);
        render(<DogSoundsPage />);
        const play = screen.getByRole("button", { name: "bark1 を再生" });
        fireEvent.click(play);
        expect(play.className).toContain("text-wafuu-shu");
        fireEvent.click(screen.getByRole("tab", { name: "録音4" }));
        expect(pause).toHaveBeenCalled();
        fireEvent.click(screen.getByRole("tab", { name: "録音1" }));
        expect(screen.getByRole("button", { name: "bark1 を再生" }).className).not.toContain(
            "text-wafuu-shu",
        );
    });

    it("marks the sounds the app plays", () => {
        const { container } = render(<DogSoundsPage />);
        const bark6 = container.querySelector<HTMLElement>('[data-sound="bark6"]');
        expect(bark6).not.toBeNull();
        expect(within(bark6 as HTMLElement).getByText("成り")).toBeTruthy();
        expect(within(bark6 as HTMLElement).getByText("終局")).toBeTruthy();
        const bark4 = container.querySelector<HTMLElement>('[data-sound="bark4"]');
        expect(bark4?.className).toContain("border-l-transparent");
    });

    it("loads a sound only when its play button is pressed", () => {
        const created: string[] = [];
        class FakeAudio {
            onended: (() => void) | null = null;
            constructor(public src = "") {
                if (src) created.push(src);
            }
            canPlayType = () => "probably";
            play = () => Promise.resolve();
            pause = () => {};
        }
        vi.stubGlobal("Audio", FakeAudio);
        render(<DogSoundsPage />);
        fireEvent.click(screen.getByRole("tab", { name: "録音4" }));
        expect(created).toEqual([]);
        fireEvent.click(screen.getByRole("button", { name: "v4_07 を再生" }));
        expect(created).toEqual(["/sounds/dog/catalog/v4_07.opus"]);
    });

    it("plays the AAC file when Opus fails to play", async () => {
        const created: string[] = [];
        class FailingOpusAudio {
            onended: (() => void) | null = null;
            constructor(public src = "") {
                if (src) created.push(src);
            }
            canPlayType = () => "maybe";
            play = () =>
                this.src.endsWith(".opus")
                    ? Promise.reject(new DOMException("unsupported", "NotSupportedError"))
                    : Promise.resolve();
            pause = () => {};
        }
        vi.stubGlobal("Audio", FailingOpusAudio);
        render(<DogSoundsPage />);
        fireEvent.click(screen.getByRole("button", { name: "bark1 を再生" }));
        await vi.waitFor(() => expect(created).toHaveLength(2));
        expect(created).toEqual([
            "/sounds/dog/catalog/bark1.opus",
            "/sounds/dog/catalog/bark1.m4a",
        ]);
    });
});

it("両形式の失敗を選んだ声に表示し、再試行すると解除する", async () => {
    let unavailable = true;
    class SampleAudio {
        onended: (() => void) | null = null;
        canPlayType = () => "maybe";
        play = () => (unavailable ? Promise.reject(new Error("unavailable")) : Promise.resolve());
        pause = () => {};
    }
    vi.stubGlobal("Audio", SampleAudio);
    try {
        render(<DogSoundsPage />);
        const play = screen.getByRole("button", { name: "bark1 を再生" });
        fireEvent.click(play);
        const message = await screen.findByRole("status");
        expect(message.textContent).toContain("再生できませんでした");
        expect(play.getAttribute("aria-describedby")).toBe(message.id);
        unavailable = false;
        fireEvent.click(play);
        expect(screen.queryByRole("status")).toBeNull();
        expect(play.hasAttribute("aria-describedby")).toBe(false);
    } finally {
        vi.unstubAllGlobals();
    }
});
