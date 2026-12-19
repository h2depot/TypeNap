# Menu sizing

`TN_Menu` and `TN_DropdownMenu` accept `size="small" | "medium" | "large"`.
The default is `medium`. The size controls the panel width, border, corners,
padding, text and row height; it does not resize the trigger button.

```jsx
<TN_Menu size="small" trigger={moreButton} items={actions} />
<TN_DropdownMenu size="medium" trigger={addButton} items={choices} />
```

Use `small` for navigation, list and inline actions, `medium` for toolbar
pickers, and `large` when the surrounding controls need more space.
Dropdown submenus inherit the parent's size, including their search field
and viewport positioning. Shared dimensions live in `menuSizing.js`.
