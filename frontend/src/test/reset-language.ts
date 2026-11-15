// Force la langue par défaut des tests (fr).
// jsdom expose navigator.language = "en-US", ce qui ferait détecter `en` sinon.
window.localStorage.setItem('lang', 'fr')
