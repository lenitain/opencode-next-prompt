/**
 * The language check rejects CJK punctuation and Han characters in the tree.
 * Source files spell those characters with Unicode escapes; Bun's bundler
 * prints the decoded characters, so build outputs restore the escapes.
 */
const BANNED = /[\u3000-\u303f\uff00-\uffef\p{Script=Han}]/gu

export function escapeCjk(text: string): string {
  return text.replace(BANNED, (character) => {
    const codePoint = character.codePointAt(0)
    if (codePoint === undefined) return character
    return `\\u${codePoint.toString(16).toUpperCase().padStart(4, "0")}`
  })
}
