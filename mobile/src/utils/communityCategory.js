// What a community category is called on screen. The stored value (for example
// "Club Communities") never changes, so filters and the panel keep working.
const DISPLAY_NAMES = { "Club Communities": "Find A Game" };

export function communityCategoryLabel(category) {
  return DISPLAY_NAMES[category] || category;
}
