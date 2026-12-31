/** Two sources as the endpoint sends them: USDA unconverted, Ciqual converted, with a French credit. */
export const SOURCES = {
    sources: [
        {
            id: 'usda',
            shortName: 'USDA',
            name: 'FoodData Central',
            publisher: 'U.S. Department of Agriculture, Agricultural Research Service',
            edition: 'SR Legacy 2018-04, Foundation 2026-04-30, FNDDS 2021-2023, Branded 2026-04-30',
            licenceName: 'CC0 1.0 Universal',
            licenceUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
            attribution:
                'U.S. Department of Agriculture, Agricultural Research Service, Beltsville Human Nutrition Research Center. FoodData Central.',
            attributionLanguage: 'en',
            homepage: 'https://fdc.nal.usda.gov/',
            converted: false,
        },
        {
            id: 'ciqual',
            shortName: 'Ciqual',
            name: 'Ciqual French food composition table',
            publisher: 'Anses',
            edition: '2025',
            licenceName: 'Licence Ouverte / Open Licence 2.0',
            licenceUrl: 'https://www.etalab.gouv.fr/licence-ouverte-open-licence/',
            attribution: 'Anses. 2025. Table de composition nutritionnelle des aliments Ciqual.',
            attributionLanguage: 'fr',
            homepage: 'https://ciqual.anses.fr/',
            converted: true,
        },
    ],
};
