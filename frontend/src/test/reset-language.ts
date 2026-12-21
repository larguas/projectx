// Épingle la langue des tests sur `fr` : les assertions sont rédigées en
// français. Le défaut de l'application est `en` (langue source, F25) ; sans
// cette épingle, jsdom (navigator.language = "en-US") détecterait `en`.
window.localStorage.setItem('lang', 'fr')
