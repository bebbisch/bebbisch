// Style preferences are separate from independent editorial/community review.
type Profile = { preferred: string; accepted: string[]; regional: string[]; unsuitable: string[] };
type Concept = { sense: string; modern: Profile; traditional: Profile };
const profile = (
	preferred: string,
	accepted: string[],
	regional: string[] = [],
	unsuitable: string[] = []
): Profile => ({ preferred, accepted, regional, unsuitable });
export const profiles: Record<string, Concept> = {
	nicht: {
		sense: 'Verneinung',
		modern: profile('nid', ['nit'], ['nöd']),
		traditional: profile('nit', ['nid'], ['nöd'])
	},
	kind: {
		sense: 'Kind',
		modern: profile('Chind', ['Kind']),
		traditional: profile('Kind', ['s Kind'], ['Chind'])
	},
	taschentuch: {
		sense: 'Tuch für die Nase',
		modern: profile('Naselümpe', ['Täschlituech', 'Nastuech'], [], ['Schirm']),
		traditional: profile('Naaseduech', ['Nastuech'], [], ['Sagg'])
	},
	regenschirm: {
		sense: 'Regenschutz',
		modern: profile('Schirm', ['Barabli', 'Rägeschirm']),
		traditional: profile('Baaräbli', ['Barabli', 'Schirm', 'Rägeschirm', 'Räägeschirm'])
	},
	tür: { sense: 'Eingang', modern: profile('Türe', ['Tür']), traditional: profile('Dyyr', ['d Dyyre']) },
	teuer: { sense: 'hoher Preis', modern: profile('tüür', ['tür']), traditional: profile('dyyr', []) }
};
export function profileNote(text: string, style: 'modern' | 'traditional') {
	const values: string[] = text.toLowerCase().match(/\p{L}+/gu) ?? [];
	const negation = profiles.nicht[style];
	if (!values.includes(negation.preferred) && negation.accepted.some((v) => values.includes(v)))
		return 'Auch belegt. In diesem Profil ist «' + negation.preferred + '» die bevorzugte Verneinung.';
	return '';
}
