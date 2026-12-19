import { expect, test } from "bun:test";
import {
  adminMascotPosition, clampMascotPosition, guestMascotPosition,
  mascotScale, mascotSpeechTop, mascotToolbarTop, scaledMascotBounds, toolbarHeight,
} from "../../client/src/utils/mascot-position";

const model = { x: 66, y: 138, width: 158, height: 156 };

test("first visit leaves the profile, categories and first post clickable, even with the toolbar open", () => {
  for (const [width, height, contentTop] of [
    [1425, 960, 608], [1351, 768, 483], [1009, 768, 483], [375, 844, 577], [305, 568, 384],
  ]) {
    const view = { width, height };
    const bounds = scaledMascotBounds(model, mascotScale(view, "guest"));
    const pos = guestMascotPosition(bounds, 360, view, contentTop, 0);
    const left = pos.x + bounds.x;
    const top = height - pos.y - 360 + bounds.y;
    expect(left).toBeCloseTo(12);
    expect(left + bounds.width + 50).toBeLessThan(width);
    expect(top + bounds.height).toBeCloseTo(contentTop - 12);
    const buttons = mascotToolbarTop(top, bounds.height, height);
    expect(Math.min(top, buttons)).toBeGreaterThan(64);
    expect(Math.max(top + bounds.height, buttons + toolbarHeight)).toBeLessThan(contentTop);
  }
});

test("a wide gutter or a compact page uses the bottom corner and leaves the toggle clear", () => {
  for (const [width, height, contentTop, gutter] of [[2310, 1024, 645, 387], [375, 812, 77, 0], [553, 320, 0, 0]]) {
    const view = { width, height };
    const b = scaledMascotBounds(model, mascotScale(view, "guest"));
    const p = guestMascotPosition(b, 360, view, contentTop, gutter);
    expect(p.x + b.x).toBeCloseTo(12);
    expect(360 + p.y - b.y - b.height).toBeCloseTo(52);
    expect(mascotToolbarTop(height - 52 - b.height, b.height, height) + toolbarHeight).toBeLessThanOrEqual(height - 52);
  }
});

test("scaling keeps the saved centre and the full-size toolbar inside the viewport at every corner", () => {
  const view = { width: 320, height: 568 };
  const b = scaledMascotBounds(model, mascotScale(view, "guest"));
  expect(b.width).toBeLessThan(110);
  expect(b.x + b.width / 2).toBeCloseTo(model.x + model.width / 2);
  expect(b.y + b.height / 2).toBeCloseTo(model.y + model.height / 2);
  for (const x of [-500, 500]) for (const y of [-900, 900]) {
    const p = clampMascotPosition({ x, y }, b, 360, view);
    const top = view.height - p.y - 360 + b.y;
    expect(p.x + b.x).toBeCloseTo(x < 0 ? 0 : view.width - b.width);
    expect(top).toBeCloseTo(y > 0 ? 0 : view.height - b.height);
    expect(mascotToolbarTop(top, b.height, view.height)).toBeCloseTo(y > 0 ? 0 : view.height - 132);
  }
});

test("the default admin position keeps the login button centre and the header accessible on small screens", () => {
  for (const [width, height] of [[320, 568], [375, 740], [390, 844], [760, 320], [1280, 800]]) {
    const view = { width, height };
    const bounds = scaledMascotBounds(model, mascotScale(view, "admin"));
    const p = adminMascotPosition(bounds, 360, view);
    const top = height - p.y - 360 + bounds.y;
    expect(p.x + bounds.x - 50).toBeGreaterThan(width / 2);
    expect(p.x + bounds.x + bounds.width).toBeCloseTo(width - 18);
    expect(top + bounds.height).toBeCloseTo(height - 12);
    expect(mascotToolbarTop(top, bounds.height, height)).toBeGreaterThan(64);
    expect(clampMascotPosition(p, bounds, 360, view)).toEqual(p);
  }
});

test("a new writer keeps the draft shelf free and manual dragging can still reach the bottom", () => {
  for (const view of [{ width: 320, height: 568 }, { width: 375, height: 740 }, { width: 1440, height: 900 }]) {
    const bounds = scaledMascotBounds(model, mascotScale(view, "admin"));
    for (const bar of [52, 86]) {
      const p = adminMascotPosition(bounds, 360, view, bar);
      const top = view.height - p.y - 360 + bounds.y;
      expect(top + bounds.height).toBeCloseTo(view.height - bar - 12);
      expect(mascotToolbarTop(top, bounds.height, view.height, true) + 176).toBeLessThan(view.height - bar);
      const manual = clampMascotPosition({ x: p.x, y: -1000 }, bounds, 360, view);
      expect(view.height - manual.y - 360 + bounds.y + bounds.height).toBeCloseTo(view.height);
    }
  }
});

test("speech clears the head and all three icons even when the toolbar is taller on a phone", () => {
  for (const [width, height] of [[320, 568], [375, 740], [760, 320], [1280, 800]]) {
    for (const mode of ["guest", "admin"] as const) {
      const body = scaledMascotBounds(model, mascotScale({ width, height }, mode));
      for (const top of [0, height - body.height - 12]) {
        const toolbar = mascotToolbarTop(top, body.height, height);
        const speech = mascotSpeechTop(top, body.height, 52, height);
        if (top === 0) expect(speech).toBe(Math.max(body.height, toolbarHeight) + 8);
        else expect(speech + 52).toBeCloseTo(Math.min(top, toolbar) - 8);
        expect(speech).toBeGreaterThanOrEqual(0);
        expect(speech + 52).toBeLessThan(height);
      }
    }
  }
  expect(mascotSpeechTop(0, 90, 300, 260)).toBe(0);
});

test("the fourth recovery button and the speech bubble fit on either edge of a small screen", () => {
  const stack = 4 * 44;
  const height = 380;
  const speech = 54;
  for (const top of [0, 290]) {
    const buttons = mascotToolbarTop(top, 90, height, true);
    expect(buttons).toBe(top ? height - stack : 0);
    const message = mascotSpeechTop(top, 90, speech, height, true);
    expect(message).toBe(top ? buttons - speech - 8 : stack + 8);
  }
});

test("transparent Live2D padding does not prevent reaching any viewport corner", () => {
  const bounds = { x: 68, y: 138, width: 156, height: 156 };
  const canvasHeight = 360;
  for (const viewport of [{width:1280,height:900},{width:375,height:812}]) {
    for (const right of [false,true]) for (const top of [false,true]) {
      const result = clampMascotPosition({ x:right?10000:-10000, y:top?10000:-10000 }, bounds, canvasHeight, viewport);
      const left = result.x + bounds.x;
      const visibleTop = viewport.height - result.y - canvasHeight + bounds.y;
      expect(left).toBe(right ? viewport.width - bounds.width : 0);
      expect(visibleTop).toBe(top ? 0 : viewport.height - bounds.height);
    }
  }
});

test("a saved position at the old canvas padding stays stable and adapts on resize", () => {
  const bounds = {x:68,y:138,width:156,height:156};
  const saved = {x:-68,y:-66};
  expect(clampMascotPosition(saved,bounds,360,{width:1280,height:900})).toEqual(saved);
  const moved = clampMascotPosition({x:1056,y:678},bounds,360,{width:375,height:812});
  expect(moved.x + bounds.x + bounds.width).toBe(375);
  expect(812 - moved.y - 360 + bounds.y).toBe(0);
});
