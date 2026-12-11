import { zxcvbn, zxcvbnOptions } from "@zxcvbn-ts/core";
import languageCommon from "@zxcvbn-ts/language-common";
import languageEn from "@zxcvbn-ts/language-en";

// WorkOS scores with these dictionaries and keyboard graphs and passes no user
// inputs. The versions are pinned to those of WorkOS's emulator, because other
// versions score some passwords differently.
zxcvbnOptions.setOptions({
  dictionary: { ...languageCommon.dictionary, ...languageEn.dictionary },
  graphs: languageCommon.adjacencyGraphs,
});

/** The zxcvbn score of a password, from 0 to 4. */
export const passwordScore = (password: string) => zxcvbn(password).score;
