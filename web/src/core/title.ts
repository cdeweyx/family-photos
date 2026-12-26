/** What the browser calls the site, in its tab, history and bookmarks. It's made from the family's name, which is private, so neither is ever written in the code. */
export const titleOf = (name: string) => `${name}${/s$/i.test(name) ? "'" : "'s"} Photo Album`
