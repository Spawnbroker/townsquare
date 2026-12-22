const icons = import.meta.glob("./assets/icons/*.png", {
  eager: true,
  import: "default",
});
const editions = import.meta.glob("./assets/editions/*.png", {
  eager: true,
  import: "default",
});

/**
 * URL of a character icon in src/assets/icons.
 * @param id file name without .png, e.g. a role ID or a team for the generic icons
 * @returns {string|undefined} undefined when there is no such icon
 */
export const iconUrl = (id) => icons[`./assets/icons/${id}.png`];

/**
 * URL of an edition logo in src/assets/editions.
 * @param id file name without .png, e.g. an edition ID or "custom"
 * @returns {string|undefined} undefined when there is no such logo
 */
export const editionUrl = (id) => editions[`./assets/editions/${id}.png`];
