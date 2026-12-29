/**
 * @jest-environment jsdom
 */
import { isWallInteractiveTarget, WALL_INTERACTIVE_SELECTOR } from '../wallTapTargets';

function mount(html: string, target: string): Element {
  document.body.innerHTML = html;
  return document.querySelector(target)!;
}

describe('the wall tap-owner layers', () => {
  it('treats controls and whole popover/menu panels as owning their tap', () => {
    expect(isWallInteractiveTarget(mount('<button id="b">Go</button>', '#b'))).toBe(true);
    expect(isWallInteractiveTarget(mount('<div role="menu"><div id="gap"></div><button role="menuitem">A</button></div>', '#gap'))).toBe(true);
    expect(isWallInteractiveTarget(mount('<div role="listbox"><div id="gap"></div></div>', '#gap'))).toBe(true);
    expect(isWallInteractiveTarget(mount('<div data-radix-popper-content-wrapper><div id="pop">Tip</div></div>', '#pop'))).toBe(true);
  });

  it('leaves dashboard background taps for the Menu tab', () => {
    expect(isWallInteractiveTarget(mount('<div id="surface">Surface</div>', '#surface'))).toBe(false);
    expect(WALL_INTERACTIVE_SELECTOR).toContain('[role="menu"]');
  });

  it('recognizes virtual keyboard keys even after simple-keyboard detaches them', () => {
    const key = mount('<div data-skbtn="a" class="hg-button">a</div>', '[data-skbtn]');
    expect(isWallInteractiveTarget(key)).toBe(true);
  });
});
