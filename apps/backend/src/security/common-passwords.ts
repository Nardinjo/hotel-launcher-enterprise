/**
 * Passwords that meet the character rules but are among the first an attacker tries: a common word
 * with capitals and a number or year on the end (Password123, Welcome2026!, Hotel@2025). A password
 * is refused when, ignoring case, look-alike characters (P@ssw0rd) and the digits and symbols at
 * its ends, it is one of these words.
 */
const COMMON = new Set([
  'password', 'passwort', 'motdepasse', 'contrasena', 'welcome', 'welkom', 'bienvenue', 'willkommen', 'benvenuto',
  'admin', 'administrator', 'root', 'user', 'guest', 'login', 'letmein', 'changeme', 'default', 'secret', 'master',
  'qwerty', 'qwertz', 'azerty', 'asdfgh', 'zxcvbn', 'qwertyuiop', 'abc', 'abcdef', 'abcdefgh', 'iloveyou', 'trustno',
  'hotel', 'reception', 'frontdesk', 'manager', 'service', 'support', 'helpdesk', 'office', 'company', 'business',
  'summer', 'winter', 'spring', 'autumn', 'monday', 'friday', 'january', 'december',
  'football', 'baseball', 'soccer', 'dragon', 'monkey', 'sunshine', 'princess', 'shadow', 'superman', 'batman',
  'starwars', 'pokemon', 'freedom', 'whatever', 'computer', 'internet', 'samsung', 'google', 'microsoft', 'android',
  'television', 'launcher', 'hilton', 'marriott', 'holiday', 'paradise', 'beach', 'ocean',
]);

const LOOK_ALIKES: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', '$': 's', '!': 'i' };

export function isCommonPassword(password: string): boolean {
  const core = password.toLowerCase().replace(/^[^a-z@$]+|[^a-z]+$/g, '');
  const variants = new Set([core, core.replace(/[013457@$!]/g, (c) => LOOK_ALIKES[c] ?? c)]);
  return [...variants].some((v) => COMMON.has(v) || COMMON.has(v.replace(/[^a-z]/g, '')));
}
