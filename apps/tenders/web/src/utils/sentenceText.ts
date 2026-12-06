export function sentenceText(value: string): string {
  const match = value.match(/\p{L}/u);
  if (match?.index === undefined || value !== value.toLocaleUpperCase('pt-BR')) return value;
  const at = match.index;
  return value.slice(0, at) + match[0].toLocaleUpperCase('pt-BR') + value.slice(at + match[0].length).toLocaleLowerCase('pt-BR');
}
