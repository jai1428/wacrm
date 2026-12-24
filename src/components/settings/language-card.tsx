'use client';

import { useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import { Check, Languages, Loader2 } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { APP_LOCALES, LOCALE_COOKIE, LOCALE_NAMES, isAppLocale, type AppLocale } from '@/i18n/locales';
import { cn } from '@/lib/utils';

// The card speaks the chosen language so people can find their way back.
const COPY: Record<AppLocale, { title: string; desc: string; note: string }> = {
  en: {
    title: 'App language',
    desc: 'The language of menus, buttons and messages in Metawox. Only changes it for you, on this browser.',
    note: 'Help articles and a few rare messages stay in English.',
  },
  hi: {
    title: 'ऐप की भाषा',
    desc: 'Metawox में मेन्यू, बटन और संदेशों की भाषा। यह सिर्फ़ आपके लिए, इस ब्राउज़र पर बदलती है।',
    note: 'मदद के लेख और कुछ कम दिखने वाले संदेश अंग्रेज़ी में रहते हैं।',
  },
  bn: {
    title: 'অ্যাপের ভাষা',
    desc: 'Metawox-এ মেনু, বোতাম ও মেসেজের ভাষা। শুধু আপনার জন্য, এই ব্রাউজারে বদলায়।',
    note: 'সাহায্যের লেখা ও কিছু কম দেখা মেসেজ ইংরেজিতে থাকে।',
  },
  mr: {
    title: 'अ‍ॅपची भाषा',
    desc: 'Metawox मधील मेनू, बटणे आणि मेसेजची भाषा. फक्त तुमच्यासाठी, या ब्राउझरवर बदलते.',
    note: 'मदतीचे लेख आणि काही क्वचित दिसणारे मेसेज इंग्रजीत राहतात.',
  },
  ta: {
    title: 'ஆப் மொழி',
    desc: 'Metawox இல் உள்ள மெனுக்கள், பொத்தான்கள், செய்திகளின் மொழி. உங்களுக்கு மட்டும், இந்த உலாவியில் மாறும்.',
    note: 'உதவிக் கட்டுரைகளும் சில அரிதான செய்திகளும் ஆங்கிலத்தில் இருக்கும்.',
  },
  te: {
    title: 'యాప్ భాష',
    desc: 'Metawox లోని మెనూలు, బటన్‌లు మరియు సందేశాల భాష. మీకు మాత్రమే, ఈ బ్రౌజర్‌లో మారుతుంది.',
    note: 'సహాయ కథనాలు మరియు కొన్ని అరుదైన సందేశాలు ఆంగ్లంలోనే ఉంటాయి.',
  },
  gu: {
    title: 'ઍપની ભાષા',
    desc: 'Metawox માં મેનૂ, બટનો અને સંદેશાની ભાષા. ફક્ત તમારા માટે, આ બ્રાઉઝરમાં બદલાય છે.',
    note: 'મદદ લેખો અને કેટલાક દુર્લભ સંદેશા અંગ્રેજીમાં જ રહે છે.',
  },
  kn: {
    title: 'ಆ್ಯಪ್ ಭಾಷೆ',
    desc: 'Metawox ನಲ್ಲಿನ ಮೆನುಗಳು, ಬಟನ್‌ಗಳು ಮತ್ತು ಸಂದೇಶಗಳ ಭಾಷೆ. ನಿಮಗೆ ಮಾತ್ರ, ಈ ಬ್ರೌಸರ್‌ನಲ್ಲಿ ಬದಲಾಗುತ್ತದೆ.',
    note: 'ಸಹಾಯ ಲೇಖನಗಳು ಮತ್ತು ಕೆಲವು ಅಪರೂಪದ ಸಂದೇಶಗಳು ಇಂಗ್ಲಿಷ್‌ನಲ್ಲೇ ಇರುತ್ತವೆ.',
  },
  ml: {
    title: 'ആപ്പ് ഭാഷ',
    desc: 'Metawox ലെ മെനുകൾ, ബട്ടണുകൾ, സന്ദേശങ്ങൾ എന്നിവയുടെ ഭാഷ. നിങ്ങൾക്ക് മാത്രം, ഈ ബ്രൗസറിൽ മാറും.',
    note: 'സഹായ ലേഖനങ്ങളും ചില അപൂർവ സന്ദേശങ്ങളും ഇംഗ്ലീഷിൽ തന്നെ തുടരും.',
  },
  pa: {
    title: 'ਐਪ ਦੀ ਭਾਸ਼ਾ',
    desc: 'Metawox ਵਿੱਚ ਮੀਨੂ, ਬਟਨਾਂ ਅਤੇ ਸੁਨੇਹਿਆਂ ਦੀ ਭਾਸ਼ਾ। ਸਿਰਫ਼ ਤੁਹਾਡੇ ਲਈ, ਇਸ ਬ੍ਰਾਊਜ਼ਰ ਵਿੱਚ ਬਦਲਦੀ ਹੈ।',
    note: 'ਮਦਦ ਲੇਖ ਅਤੇ ਕੁਝ ਵਿਰਲੇ ਸੁਨੇਹੇ ਅੰਗਰੇਜ਼ੀ ਵਿੱਚ ਹੀ ਰਹਿਣਗੇ।',
  },
  ur: {
    title: 'ایپ کی زبان',
    desc: 'Metawox میں مینو، بٹنوں اور پیغامات کی زبان۔ صرف آپ کے لیے، اس براؤزر میں بدلتی ہے۔',
    note: 'مدد کے مضامین اور کچھ کم نظر آنے والے پیغامات انگریزی میں ہی رہیں گے۔',
  },
  pt: {
    title: 'Idioma do app',
    desc: 'O idioma dos menus, botões e mensagens do Metawox. Muda só para você, neste navegador.',
    note: 'Algumas telas mais novas ainda estão em inglês.',
  },
  es: {
    title: 'Idioma de la app',
    desc: 'El idioma de los menús, botones y mensajes de Metawox. Solo cambia para ti, en este navegador.',
    note: 'Algunas pantallas nuevas siguen en inglés.',
  },
  ko: {
    title: '앱 언어',
    desc: 'Metawox의 메뉴, 버튼, 메시지 언어입니다. 이 브라우저에서 나에게만 적용됩니다.',
    note: '일부 새 화면은 아직 영어로 표시됩니다.',
  },
};

function saveLocale(locale: AppLocale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
}

/** Pick the app language (roadmap #41). Saved in a cookie read by src/i18n/request.ts. */
export function LanguageCard({ className }: { className?: string }) {
  const router = useRouter();
  const raw = useLocale();
  const current: AppLocale = isAppLocale(raw) ? raw : 'en';
  const [pending, startTransition] = useTransition();
  const copy = COPY[current];

  function choose(next: AppLocale) {
    if (next === current) return;
    saveLocale(next);
    startTransition(() => router.refresh());
  }

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Languages className="size-4" aria-hidden />
          {copy.title}
          {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />}
        </CardTitle>
        <CardDescription>{copy.desc}</CardDescription>
      </CardHeader>
      <CardContent>
        <div role="radiogroup" aria-label={copy.title} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {APP_LOCALES.map((code) => {
            const active = code === current;
            return (
              <button
                key={code}
                type="button"
                role="radio"
                aria-checked={active}
                lang={code}
                disabled={pending}
                onClick={() => choose(code)}
                className={cn(
                  'flex items-center justify-between rounded-md border px-3 py-2 text-left text-sm transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  active ? 'border-primary bg-primary/5' : 'hover:bg-muted',
                )}
              >
                <span>
                  <span className="block font-medium">{LOCALE_NAMES[code].native}</span>
                  {LOCALE_NAMES[code].native !== LOCALE_NAMES[code].name && (
                    <span className="block text-xs text-muted-foreground">{LOCALE_NAMES[code].name}</span>
                  )}
                </span>
                {active && <Check className="size-4 text-primary" aria-hidden />}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">{copy.note}</p>
      </CardContent>
    </Card>
  );
}
