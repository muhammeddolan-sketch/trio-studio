/** Terminalde çalıştırılabilecek kod bloklarının dil adları. Dili yazılmamış blok komut sayılmaz. */
export const shellLanguages = [
  'powershell', 'pwsh', 'ps1', 'ps', 'cmd', 'bat', 'batch', 'dos', 'bash', 'sh', 'zsh', 'shell', 'console', 'terminal', 'shellsession', 'shell-session'
] as const
export type ShellLanguage = (typeof shellLanguages)[number]

export const isShellLanguage = (language: string): language is ShellLanguage => (shellLanguages as readonly string[]).includes(language)
