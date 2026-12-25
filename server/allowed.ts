/** The only things in the library a page can ask for: the catalog, the family's name, pictures by id and what's said in a film, and what search reads.
 *  Everything else in there (the saved edits, the analysis, backups) stays out of reach, whatever it's called. */
const FILES = /^(?:catalog\.json|settings\.json|name(?:-phone|-icon)?\.svg|media\/micro-\d+\.jpg|media\/(?:s|m|flip|r\/[sml])\/[\w-]+\.jpg|said\/[\w-]+\.json|search\/(?:search\.json|words\.(?:txt|bin)|pictures\.bin))$/
export const allowed = (file: string) => FILES.test(file)
