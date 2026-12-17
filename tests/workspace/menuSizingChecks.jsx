import React from 'react';
import { createRoot } from 'react-dom/client';
import TN_Menu from '../../src/Components/TNDesignSystem/TN_Menu';
import TN_DropdownMenu from '../../src/Components/TNDesignSystem/TN_DropdownMenu';

// Exercise the public size prop and the actual portalled layout, in both themes.
export async function checkMenuSizes(check, until, wait) {
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'fixed', top: '20px', left: '20px', zIndex: 12000 });
  document.body.appendChild(host);
  const root = createRoot(host);
  try {
    for (const Component of [TN_Menu, TN_DropdownMenu]) for (const theme of ['light', 'dark']) {
      const measurements = [];
      for (const size of ['small', 'medium', 'large']) {
        const id = `${Component.name}-${theme}-${size}`;
        let selections = 0;
        root.render(<Component key={id} size={size} theme={theme}
          trigger={<button data-size-check={id}>Menu</button>}
          items={[
            { label: id, onClick: () => selections++ },
            ...(Component === TN_DropdownMenu ? [{ label: 'Submenu', submenu: {
              title: 'Choices', search: { value: '', onChange: () => {}, placeholder: 'Search' },
              items: [{ label: `Child ${id}`, onClick: () => selections++ }],
            } }] : []),
          ]} />);
        const trigger = await until(() => host.querySelector(`[data-size-check="${id}"]`), id);
        const triggerHeight = trigger.getBoundingClientRect().height;
        trigger.click();
        const panel = await until(() => [...document.querySelectorAll('[data-tn-popup-panel]')]
          .find(panel => panel.textContent.includes(id)), `${id} panel`);
        await wait(180);
        const row = panel.querySelector('[role="menuitem"]') ?? panel.firstElementChild;
        const font = parseFloat(getComputedStyle(row).fontSize);
        const height = row.offsetHeight;
        measurements.push({ font, height, width: panel.offsetWidth });
        check(trigger.getBoundingClientRect().height === triggerHeight, `${id} leaves the trigger size intact`);
        const border = parseFloat(getComputedStyle(panel).borderTopWidth);
        if (Component === TN_Menu) check(border >= 2, `${id} keeps at least a 2px border`);
        if (size === 'small') check(height <= 32 && font <= 12 && border === (Component === TN_Menu ? 2 : 1),
          `${id} uses compact text, rows and border`);
        if (Component === TN_DropdownMenu) {
          const parent = panel.querySelector('[aria-haspopup="menu"]');
          parent.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
          const child = await until(() => document.getElementById(parent.getAttribute('aria-controls'))
            ?.querySelector('[data-tn-popup-panel]'), `${id} submenu`);
          await wait(180);
          const childRow = child.querySelector('[role="menuitem"]');
          check(childRow.offsetHeight === height && parseFloat(getComputedStyle(childRow).fontSize) === font
            && parseFloat(getComputedStyle(child.querySelector('input')).fontSize) === font,
          `${id} submenu and search inherit its size`);
          const bounds = child.getBoundingClientRect();
          check(bounds.left >= 0 && bounds.right <= innerWidth, `${id} submenu stays within the viewport`);
          childRow.click();
        } else row.click();
        check(selections === 1, `${id} selection still works`);
        await wait(250);
      }
      check(measurements.every((value, index) => !index || (value.font > measurements[index - 1].font
        && value.height > measurements[index - 1].height && value.width >= measurements[index - 1].width)),
      `${Component.name} sizes grow consistently in ${theme} theme`);
    }
  } finally {
    root.unmount();
    host.remove();
  }
}
