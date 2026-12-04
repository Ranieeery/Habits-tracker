export function matchesName(name: string, query: string) {
	const normalize = (s: string) =>
		s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");
	return normalize(name).includes(normalize(query.trim()));
}
