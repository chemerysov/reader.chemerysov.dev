// A sentence in each language, for hearing a voice before choosing it.

import type { Language } from "./languages"

export const SAMPLES: Partial<Record<Language, string>> = {
  en: "This is how I sound when I read to you. Paste a text, and I will carry on from here.",
  es: "Así sueno cuando te leo en voz alta. Pega un texto y seguiré desde aquí.",
  fr: "Voici ma voix quand je vous fais la lecture. Collez un texte, et je continuerai à partir d'ici.",
  de: "So klinge ich, wenn ich Ihnen vorlese. Fügen Sie einen Text ein, und ich lese von hier aus weiter.",
  it: "Questa è la mia voce quando leggo per te. Incolla un testo e continuerò da qui.",
  pt: "É assim que eu soo quando leio para você. Cole um texto e eu continuo a partir daqui.",
  nl: "Zo klink ik als ik je voorlees. Plak een tekst, en ik lees vanaf hier verder.",
  pl: "Tak brzmię, kiedy czytam na głos. Wklej tekst, a będę czytać dalej od tego miejsca.",
  uk: "Ось так я звучу, коли читаю вголос. Вставте текст, і я продовжу з цього місця.",
  ru: "Вот так я звучу, когда читаю вслух. Вставьте текст, и я продолжу с этого места.",
  sv: "Så här låter jag när jag läser högt. Klistra in en text, så fortsätter jag härifrån.",
  da: "Sådan lyder jeg, når jeg læser højt. Indsæt en tekst, så fortsætter jeg herfra.",
  tr: "Size bir şey okurken sesim böyle çıkıyor. Bir metin yapıştırın, buradan devam edeyim.",
}
