const plainWord = /^[A-Za-z0-9_@%+=:,./-]+$/;

const quoteWord = word => (plainWord.test(word) ? word : JSON.stringify(word));

export const quoteCommandLine = (command, args = []) => [command, ...args].map(quoteWord).join(" ");
