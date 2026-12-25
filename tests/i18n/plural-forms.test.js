// Point 15, part 2, items 4 and 5 (user 2026-12-25: "the rest is fine"): texts that counted with "line(s)" or "dag(er)" write one or several properly, as the newer
// texts do, in both languages; and the English "The routes of 1 line is not written yet, and are lost" has its grammar right.
import { describe, it, expect } from 'vitest';
import { t, setLang } from '../../src/i18n/strings.js';

/** [key, args for n] */
const TEXTS = /** @type {[string, (n: number) => any[]][]} */ ([
  ['ntNowInvalid', (n) => [n]], ['ntSkipped', (n) => [n]], ['ntDeleteNetwork', (n) => ['Nett', n]], ['ntDeleteGroup', (n) => ['Gr', n]], ['ntUpdateNetworks', (n) => [n]],
  ['deleteLinesConfirm', (n) => [n]], ['labelDeleteConfirm', (n) => [n, n]], ['vehicleDeleteConfirm', (n) => [n, n]], ['pasteGrowConfirm', (n) => [n, n]],
  ['chk:cancel-not-running', (n) => [String(n)]], ['chk:cell-dates-short', (n) => [String(n)]],
]);

describe('no "(s)" or "(er)" in a text that counts', () => {
  for (const lang of /** @type {const} */ (['en', 'no'])) {
    for (const [key, args] of TEXTS) {
      for (const n of [1, 2, 3]) {
        it(`${lang} ${key} with ${n}`, () => {
          setLang(lang);
          expect(t(key, ...args(n))).not.toMatch(/[A-Za-zæøåÆØÅ]\((s|r|er|e|ene)\)/);
          setLang('no');
        });
      }
    }
  }
});

describe('the singular and the plural read right', () => {
  it('Norwegian: "Slette 1 linje?" and "Slette 2 linjer?"; "På 1 dag" and "På 3 dager"', () => {
    setLang('no');
    expect(t('deleteLinesConfirm', 1)).toBe('Slette 1 linje? Filen flyttes til mappen for sikkerhetskopier.');
    expect(t('deleteLinesConfirm', 2)).toBe('Slette 2 linjer? Filene flyttes til mappen for sikkerhetskopier.');
    expect(t('chk:cell-dates-short', '1')).toBe('På 1 dag står turen igjen med bare ett stopp når tidene som er slått av, tas ut: de dagene eksporteres ikke.');
    expect(t('chk:cell-dates-short', '3')).toContain('På 3 dager står turen');
    expect(t('chk:cancel-not-running', '1')).toBe('Innstilt på 1 dag turen ikke kjører; disse tas ikke med.');
    expect(t('chk:cancel-not-running', '2')).toBe('Innstilt på 2 dager turen ikke kjører; disse tas ikke med.');
    expect(t('ntSkipped', 1)).toBe('1 linje ble utelatt: et nettverk tar bare linjer fra sin egen autoritet.');
    expect(t('ntSkipped', 4)).toBe('4 linjer ble utelatt: et nettverk tar bare linjer fra sin egen autoritet.');
    expect(t('ntNowInvalid', 1)).toContain('1 linje har nå et nettverk');
    expect(t('ntNowInvalid', 2)).toContain('2 linjer har nå et nettverk');
    expect(t('ntDeleteNetwork', 'N', 1)).toBe('Slette nettverket «N»? 1 linje går tilbake til autoritetens eget nettverk.');
    expect(t('ntDeleteNetwork', 'N', 2)).toBe('Slette nettverket «N»? 2 linjer går tilbake til autoritetens eget nettverk.');
    expect(t('ntDeleteGroup', 'G', 1)).toBe('Slette gruppen «G» (1 linje)? Linjen beholdes.');
    expect(t('ntDeleteGroup', 'G', 2)).toBe('Slette gruppen «G» (2 linjer)? Linjene beholdes.');
    expect(t('labelDeleteConfirm', 1, 1)).toBe('Slette 1 etikett? 1 linje bruker den; kolonnene beholder navnet, i grått.');
    expect(t('labelDeleteConfirm', 2, 3)).toBe('Slette 2 etiketter? 3 linjer bruker dem; kolonnene beholder navnet, i grått.');
    expect(t('vehicleDeleteConfirm', 1, 2)).toBe('Slette 1 kjøretøy? 2 linjer bruker det; kolonnene beholder navnet, i grått.');
    expect(t('vehicleDeleteConfirm', 3, 1)).toBe('Slette 3 kjøretøy? 1 linje bruker dem; kolonnene beholder navnet, i grått.');
    expect(t('pasteGrowConfirm', 1, 1)).toBe('Dette limer inn 1 ny rad og 1 ny kolonne. Fortsette?');
    expect(t('pasteGrowConfirm', 2, 3)).toBe('Dette limer inn 2 nye rader og 3 nye kolonner. Fortsette?');
  });
  it('English', () => {
    setLang('en');
    expect(t('deleteLinesConfirm', 1)).toBe('Delete 1 line? The file is moved to the backup folder.');
    expect(t('deleteLinesConfirm', 2)).toBe('Delete 2 lines? The files are moved to the backup folder.');
    expect(t('ntSkipped', 1)).toBe('1 line was left out: a Network only takes lines of its own Authority.');
    expect(t('ntSkipped', 2)).toBe('2 lines were left out: a Network only takes lines of its own Authority.');
    expect(t('ntNowInvalid', 1)).toContain('1 line now has a Network that belongs to another Authority. Change its Network');
    expect(t('ntNowInvalid', 2)).toContain('2 lines now have a Network that belongs to another Authority. Change their Network');
    expect(t('ntDeleteNetwork', 'N', 1)).toBe('Delete the Network "N"? 1 line goes back to the Authority\'s own Network.');
    expect(t('ntDeleteNetwork', 'N', 2)).toBe('Delete the Network "N"? 2 lines go back to the Authority\'s own Network.');
    expect(t('ntDeleteGroup', 'G', 1)).toBe('Delete the group "G" (1 line)? The line stays.');
    expect(t('ntDeleteGroup', 'G', 2)).toBe('Delete the group "G" (2 lines)? The lines stay.');
    expect(t('ntUpdateNetworks', 1)).toContain('(1 Network). Move the Network to the new Authority too?');
    expect(t('ntUpdateNetworks', 2)).toContain('(2 Networks). Move the Networks to the new Authority too?');
    expect(t('labelDeleteConfirm', 1, 1)).toBe('Delete 1 label? 1 line uses it; its columns keep the name, in grey.');
    expect(t('labelDeleteConfirm', 2, 3)).toBe('Delete 2 labels? 3 lines use them; their columns keep the name, in grey.');
    expect(t('vehicleDeleteConfirm', 1, 2)).toBe('Delete 1 vehicle? 2 lines use it; its columns keep the name, in grey.');
    expect(t('pasteGrowConfirm', 1, 1)).toBe('This paste adds 1 row and 1 column. Go ahead?');
    expect(t('pasteGrowConfirm', 2, 3)).toBe('This paste adds 2 rows and 3 columns. Go ahead?');
    expect(t('chk:cancel-not-running', '1')).toBe('Cancelled on 1 day the trip does not run; these are left out.');
    expect(t('chk:cancel-not-running', '2')).toBe('Cancelled on 2 days the trip does not run; these are left out.');
    expect(t('chk:cell-dates-short', '1')).toContain('On 1 day only one stop');
    expect(t('chk:cell-dates-short', '2')).toContain('On 2 days only one stop');
    setLang('no');
  });
  it('English: the routes of a line "are" not written yet, whether there is one line or several', () => {
    setLang('en');
    expect(t('impDiscardLinks', 1)).toBe('The routes of 1 line are not written yet, and are lost.');
    expect(t('impDiscardLinks', 2)).toBe('The routes of 2 lines are not written yet, and are lost.');
    expect(t('impLinksLeft', 1)).toBe('The routes of 1 line are not written yet. Import writes them.');
    expect(t('impLinksLeft', 3)).toBe('The routes of 3 lines are not written yet. Import writes them.');
    setLang('no');
  });
});
