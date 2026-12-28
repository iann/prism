import { isVirtualKeyboardTarget } from './keyboardTarget';

/**
 * Controls that own their tap on the wall (#1003, #258). The wall dock's
 * at-rest handler and the E2E helpers both use this list, so a control that
 * acts on the first tap in the browser is also avoided by the test picker.
 */
export const WALL_INTERACTIVE_SELECTOR = [
  '[data-auto-hide-keep]',
  '[data-takes-taps]',
  '[role="dialog"]',
  '[role="alertdialog"]',
  '[role="menu"]',
  '[role="listbox"]',
  '[data-radix-popper-content-wrapper]',
  '[data-radix-popper-content-wrapper] > *',
  'label',
  'summary',
  'button',
  'a[href]',
  'audio[controls]',
  'video[controls]',
  'input:not([type="hidden"])',
  'select',
  'textarea',
  'details',
  '[role="button"]',
  '[role="link"]',
  '[role="checkbox"]',
  '[role="switch"]',
  '[role="radio"]',
  '[role="slider"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="option"]',
  '[role="tab"]',
  '[role="combobox"]',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="spinbutton"]',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable]:not([contenteditable="false"])',
  '[data-virtual-keyboard]',
  '[data-skbtn]',
  '.hg-button',
  '.simple-keyboard',
  '.hg-theme',
].join(', ');

/** True when a tap belongs to a control rather than the dashboard surface. */
export function isWallInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return target.closest(WALL_INTERACTIVE_SELECTOR) !== null || isVirtualKeyboardTarget(target);
}
