import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BookOpen,
  Boxes,
  Bot,
  Compass,
  FileText,
  FlaskConical,
  FolderKanban,
  GitBranch,
  ListChecks,
  MonitorSmartphone,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
  Video,
} from 'lucide-react';
import type { ComponentType } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { cn } from '../lib/utils';

interface GuideSection {
  id: string;
  title: string;
  icon: ComponentType<{ className?: string }>;
  route: string;
  what: string;
  when: string;
  example: { project: string; steps: string[] };
  outputs?: string[];
}

const sections: GuideSection[] = [
  {
    id: 'idea',
    title: 'الفكرة من المنتج',
    icon: BookOpen,
    route: '/',
    what:
      'ديف بروف بياخد المشروع بتاعك زي ما هو، ويطلّع منه الدليل اللي بتشرح بيه للناس: دوكيومنتيشن من الكود نفسه، اختبارات بتتفتح على المتصفح، وجولات تفاعلية بتورّي الشاشة خطوة خطوة. كل حاجة بتتطلّع من المشروع، مفيش حاجة بتتخمّن.',
    when:
      'لما تسلّم مشروع لعميل، أو تدخل حد جديد على التيم، أو تحاول تفتكر إنت نفسه عملت إيه في الكود بعد شهرين.',
    example: {
      project: 'ديف بروف نفسه',
      steps: [
        'افتح المشاريع وضيف المشروع بمصدر واحد: لينك ريبو، أو فولدر على جهازك، أو لينك موقع شغّال.',
        'شغّل التحليل، وبعدها الدوكيومنتيشن، وبعدها الاختبارات، وبعدها الجولة.',
        'كل اللي بيتولّد بيرجع لنفس النسخة من المشروع، فتقدر تقول للعميل: ده مأخوذ من النسخة رقم كذا.',
      ],
    },
    outputs: ['صفحة دوكيومنتيشن لكل موديول', 'اختبار لكل route', 'جولة تفاعلية تنفع تبعتها للعميل'],
  },
  {
    id: 'projects',
    title: 'المشاريع والمصادر والنسخ',
    icon: FolderKanban,
    route: '/projects',
    what:
      'المشروع هو الحاوية: فيه اسم، عميل، نوع، ومصادر (فولدر محلي، ريبو، أو لينك موقع). وكل شغل بيتم على «نسخة» من المشروع، والنسخة بتتثبت بلابل عشان تعرف بالظبط الشغل ده اتعمل على إيه.',
    when:
      'أول ما تبدأ تشتغل على مشروع جديد، وقبل كل تسليم كبير (نسخة جديدة = لقطة جديدة).',
    example: {
      project: 'MED CMMS',
      steps: [
        'ضيف المشروع وسمّيه MED CMMS، ونوعه تطبيق ويب، واربطه بالعميل.',
        'زوّد نسخة اسمها v1.4 وحط ملاحظة: التسليم اللي فيه صفحة المخزون.',
        'شغّل التحليل والاختبارات على النسخة دي. لما تعمل v1.5 بعدين، المقارنة تبقى بين نسختين واضحتين.',
      ],
    },
  },
  {
    id: 'analyzer',
    title: 'محلل المشروع',
    icon: Boxes,
    route: '/analyzer',
    what:
      'بيقرا الكود وبيطلّع: التقنيات المستخدمة وإثباتها من الملفات، الـ dependencies، كل route وفين مكانه في الكود، الـ components، الـ API endpoints، المتغيرات اللي بتتقرا من البيئة، والتودو والـ FIXMEs، وكمان مين بيستخدم مين (أي صفحة بتستدعي أي component). وفي الآخر مشاكل مرتبة بدرجة خطورتها.',
    when:
      'قبل أي تسليم، وقبل ما تدخل على كود حد تاني، ولما تحس المشروع كبر ومبقيتش فاكر فيه إيه.',
    example: {
      project: 'learning-roadmaps',
      steps: [
        'افتح المحلل واختار المشروع والنسخة.',
        'بص على قائمة الـ routes: كل واحدة مكتوب جنبها الملف والسطر، فتقدر تروح للكود على طول.',
        'بص على قسم المشاكل: لو فيه TODO في مكان حسّاس، أو متغير بيئة مستخدم ومش متعرّف، هتلاقيه مكتوب.',
      ],
    },
    outputs: ['خريطة routes', 'قائمة components', 'قائمة endpoints', 'مشاكل بدرجة خطورة'],
  },
  {
    id: 'documentation',
    title: 'الدوكيومنتيشن',
    icon: FileText,
    route: '/documentation',
    what:
      'بيحوّل نتيجة التحليل لصفحات Markdown: صفحة لكل موديول وصفحة لكل شاشة وصفحة لكل component، وفوقهم صفحة تعريف بالمشروع وجدول بالـ routes. كل صفحة بتقول الشاشة دي بتعمل إيه، بتاخد إيه، بتطلّع إيه، ومصدرها من أنهي ملفات. لو المعلومة مش في الكود، الصفحة بتقول إنها مش موجودة بدل ما تألّفها.',
    when:
      'لما تسلّم مشروع، أو تعمل onboarding لحد جديد، أو محتاج تشرح للعميل النظام ماشي إزاي من غير ما تفتح الكود قصاده.',
    example: {
      project: 'MED CMMS',
      steps: [
        'بعد ما التحليل يخلص، افتح الدوكيومنتيشن واختار المشروع.',
        'ولّد الصفحات، ونزّل الملفات (Markdown أو PDF) وابعتهم للعميل.',
        'لو عندك مفتاح AI، شغّل التخصيب عشان الوصف يطلع أحسن. من غير مفتاح، النص بيتولّد من التحليل لوحده وبيبقى صادق بس أقل شرحًا.',
      ],
    },
    outputs: ['صفحة تعريف', 'جدول routes', 'صفحة لكل شاشة وcomponent', 'Markdown أو PDF'],
  },
  {
    id: 'qa',
    title: 'الاختبارات والجودة',
    icon: FlaskConical,
    route: '/qa',
    what:
      'بيشغّل متصفح حقيقي على الـ routes: الصفحة بتفتح، فيه console errors ولا لأ، العنوان الأساسي ظاهر، وفي طلبات شبكة فشلت ولا لأ، وكمان على أكتر من مقاس شاشة. كل حالة بتتسجل، حتى اللي معرفتش تشتغل، ومفيش حالة بتتحسب ناجحة من غير تشغيل فعلي.',
    when:
      'قبل أي تسليم، وبعد أي تعديل كبير، ولما العميل يقول «فيه حاجة بايظة» وعايز تعرف هي فين.',
    example: {
      project: 'learning-roadmaps',
      steps: [
        'اتأكد إن الـ Local Agent متصل، لأنه هو اللي بيفتح المتصفح على جهازك.',
        'حدّد الـ routes (مثلًا: /, /courses, /course/1) واضغط تشغيل.',
        'افتح النتيجة: كل route وجنبها الحالات، والأخطاء، والصور. اللي فشل بيبقى فيه سبب مكتوب مش علامة حمرا وخلاص.',
      ],
    },
    outputs: ['تقرير حالة لكل route', 'أخطاء الكونسول', 'طلبات فاشلة', 'صور من التشغيل'],
  },
  {
    id: 'demo',
    title: 'استوديو العرض المرئي',
    icon: Video,
    route: '/demo-studio',
    what:
      'بياخد صور ومقاطع من الشاشات الحقيقية بتاعت المشروع، فتقدر تجهّز عرض للعميل من الشاشة نفسها، مش من موك أب متعمول بإيدك.',
    when:
      'قبل اجتماع مع عميل أو مستثمر، أو لما تحب تورّي حد شكل النظام من غير ما تفتحهوله.',
    example: {
      project: 'أي مشروع ليه لينك شغّال',
      steps: [
        'اختار الشاشات اللي عايزها من المشروع.',
        'خد لقطات أو تسجيل قصير.',
        'رتّبهم في عرض واحد وابعته.',
      ],
    },
  },
  {
    id: 'tours',
    title: 'الجولات التفاعلية',
    icon: Compass,
    route: '/tours',
    what:
      'الجولة هي مجموعة خطوات بتظهر جوه التطبيق نفسه: «دوس هنا»، «شوف ده»، «بعد كده اروح هنا». الجولة بتتبني من مسح حقيقي للشاشات، فكل خطوة مربوطة بعنصر موجود فعلًا. وتقدر تجيب الخطوات بالـ AI، تعدّلها في المحرر، وتشغّلها على المتصفح قبل ما تنشرها.',
    when:
      'لما تعمل onboarding لعميل جديد، أو تشرح ميزة جديدة لمستخدمين موجودين، أو تعمل تدريب موظفين على النظام.',
    example: {
      project: 'MED CMMS',
      steps: [
        'اعمل جولة جديدة على نسخة المشروع، واختار نوعها (تدريب مثلًا).',
        'خلّي الماسح يمشي على الشاشات، وبعدها إما تكتب الخطوات بنفسك أو تسيب الـ AI يقترحها من نتيجة المسح.',
        'افتح المحرر، ظبّط مكان كل خطوة والكلام اللي بيظهر.',
        'شغّل التحقق: لو الجولة مش متأكد إنها شغالة على النسخة دي، هتفضل «مش متحقق منها» ومش هتتنشر.',
        'انشر، وبعدها ابعت اللينك للعميل.',
      ],
    },
    outputs: ['جولة جوه التطبيق', 'لينك نشر', 'تقرير تحقق', 'أرقام استخدام'],
  },
  {
    id: 'sdk',
    title: 'الـ SDK بتاع الجولات',
    icon: GitBranch,
    route: '/tours',
    what:
      'سكريبت صغير بتحطه في موقعك بسطر واحد، وبعدها الجولات اللي عملتها في ديف بروف بتشتغل جوه موقعك إنت، مش جوه ديف بروف. السكريبت بيتحمّل لوحده، ولو الجولة وقعت أو الشبكة قطعت، موقعك بيكمل عادي.',
    when:
      'لما يكون عندك موقع شغّال وعايز تحط فيه الجولات اللي عملتها.',
    example: {
      project: 'موقع عميل عندك',
      steps: [
        'من صفحة الجولات، اعمل مفتاح نشر للمشروع.',
        'حط سطر السكريبت في موقعك، ومعاه المفتاح.',
        'افتح موقعك: الجولة هتلاقيها شغالة، ومفيش أي كود من ديف بروف بيدخل في منطق موقعك.',
      ],
    },
  },
  {
    id: 'reports',
    title: 'التقارير والجاهزية',
    icon: FileText,
    route: '/reports',
    what:
      'بيجمع كل الأدلة في مكان واحد: التحليل، الدوكيومنتيشن، نتائج الاختبارات، حالة الجولات. الجاهزية بتتحسب من الأدلة الحقيقية، فمش هتلاقي مشروع مكتوب عليه «جاهز» وهو لسه فيه اختبارات فاشلة أو جولة مش متحقق منها.',
    when:
      'قبل التسليم، وقبل ما تقول للعميل «خلصنا».',
    example: {
      project: 'MED CMMS',
      steps: [
        'افتح التقارير واختار المشروع.',
        'بص على اللي ناقص: اختبار مش متشغّل، أو دوكيومنتيشن قديم.',
        'كمّل الناقص، وبعدها اعمل التقرير وابعته.',
      ],
    },
  },
  {
    id: 'approvals',
    title: 'مركز الموافقات',
    icon: ShieldCheck,
    route: '/approvals',
    what:
      'أي خطوة خطيرة (زي نشر جولة للعميل) بتتحوّل لطلب موافقة، والطلب مربوط بمحتوى معيّن. لو المحتوى اتغيّر، الموافقة القديمة مش بتنفع، ولازم موافقة جديدة.',
    when:
      'لما تشتغل مع حد تاني على نفس المشروع، أو لما تحب تسجّل إن العميل وافق على حاجة معيّنة.',
    example: {
      project: 'أي مشروع بتسلّمه',
      steps: [
        'لما تحاول تنشر جولة، الطلب بيتعمل لوحده.',
        'وافق من صفحة الموافقات.',
        'لو عدّلت الجولة بعد الموافقة، النظام هيطلب موافقة جديدة، لأن اللي اتوافق عليه اتغيّر.',
      ],
    },
  },
  {
    id: 'portals',
    title: 'بوابات العملاء',
    icon: Bot,
    route: '/portals',
    what:
      'لينك خاص لكل عميل، بيفتح على اللي إنت عايزه بس: التقارير، الجولات، أو الدوكيومنتيشن. العميل مش بيدخل على حسابك ولا بيشوف مشاريع حد تاني.',
    when:
      'لما يكون عندك أكتر من عميل وعايز كل واحد يشوف اللي يخصه.',
    example: {
      project: 'عميل عنده أكتر من مشروع',
      steps: [
        'اعمل بوابة للعميل واربطها بمشاريعه.',
        'حدّد إيه اللي يظهر فيها.',
        'ابعت اللينك، والعميل يفتح ويشوف من غير حساب.',
      ],
    },
  },
  {
    id: 'agents',
    title: 'الـ Agent المحلي',
    icon: MonitorSmartphone,
    route: '/agents',
    what:
      'برنامج صغير بتشغّله على جهازك. هو اللي بيفتح المتصفح، بياخد الصور، وبيشغّل الاختبارات على مشروعك المحلي. من غيره، الاختبارات والصور مش هتشتغل، لأن ديف بروف نفسه مش بيقدر يوصل لجهازك.',
    when:
      'لما تحب تختبر مشروع لسه على جهازك، أو مش منشور.',
    example: {
      project: 'مشروع لسه بتشتغل عليه',
      steps: [
        'افتح صفحة الـ Agents، اعمل pairing، وشغّل الـ agent على جهازك.',
        'اتأكد إنه ظاهر «متصل».',
        'ارجع للمشروع وشغّل الاختبارات: هتلاقيها بتشتغل على الفولدر اللي إنت حددته.',
      ],
    },
  },
  {
    id: 'ai',
    title: 'المساعد الذكي',
    icon: Sparkles,
    route: '/ai',
    what:
      'بيساعدك تكتب أو تحسّن النصوص (زي وصف الشاشات أو خطوات الجولة). شغّال بمفتاح بتاعك إنت على أي مزود متوافق مع OpenAI. من غير مفتاح، المنتج بيكمل شغل عادي بالنص اللي جاي من التحليل.',
    when:
      'لما تحب الشرح يطلع أنضف وأقرب للعميل، مش مجرد وصف جاف.',
    example: {
      project: 'أي مشروع',
      steps: [
        'حط المفتاح في الإعدادات.',
        'ارجع للدوكيومنتيشن أو المحرر وشغّل التخصيب.',
        'قارن النص قبل وبعد، واختار اللي يعجبك.',
      ],
    },
  },
  {
    id: 'limits',
    title: 'إيه اللي المنتج مش بيعمله',
    icon: TriangleAlert,
    route: '/',
    what:
      'المنتج بيقول الحقيقة عن حدوده: لو route مش قادر يحدده من الكود، هتلاقيه مكتوب إنه مش معروف. لو الاختبار مش اتشغّل، مش هيتحسب ناجح. لو الجولة مش اتحققت، مش هتتنشر. ولو مفيش agent متصل، الاختبارات مش هتشتغل وهي بتقولك كده.',
    when: 'دايمًا. اقرا الحدود قبل ما تبعت أي تقرير لعميل.',
    example: {
      project: 'أي مشروع',
      steps: [
        'لو لقيت خانة فاضية، دي غالبًا حاجة الكود مش بيقولها بوضوح.',
        'افتح الملف اللي مكتوب جنب العنصر واتأكد بنفسك.',
        'لو محتاج تغطية أكتر، ضيف تكوين للمشروع (زي مسار الراوتر) وسيب التحليل يقراه.',
      ],
    },
  },
];

const quickLinks: Array<{ to: string; label: string; icon: ComponentType<{ className?: string }> }> = [
  { to: '/analyzer', label: 'شغّل تحليل', icon: Boxes },
  { to: '/documentation', label: 'ولّد دوكيومنتيشن', icon: FileText },
  { to: '/qa', label: 'شغّل اختبارات', icon: FlaskConical },
  { to: '/tours', label: 'اعمل جولة', icon: Compass },
  { to: '/reports', label: 'شوف التقارير', icon: ListChecks },
];

export function GuidePage(): JSX.Element {
  const [active, setActive] = useState<string>(sections[0]?.id ?? '');
  const activeSection = useMemo(
    () => sections.find((section) => section.id === active) ?? sections[0],
    [active],
  );

  return (
    <div dir="rtl" lang="ar" className="space-y-6">
      <Card className="overflow-hidden">
        <div className="bg-gradient-to-l from-primary/15 via-primary/5 to-transparent px-6 py-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-3xl space-y-2">
              <div className="flex items-center gap-2">
                <span className="grid h-9 w-9 place-items-center rounded-md bg-primary/15 text-primary">
                  <BookOpen className="h-5 w-5" />
                </span>
                <h1 className="font-display text-xl font-semibold text-foreground">شرح المنتج بالعامية</h1>
                <Badge tone="primary">بالعربي المصري</Badge>
              </div>
              <p className="text-sm leading-7 text-muted-foreground">
                كل جزء في ديف بروف مشروح هنا بالعامية: بيعمل إيه، امتى تحتاجه، ومثال حقيقي على مشروع من مشاريعك.
                اقرا الجزء اللي محتاجه، وافتح الشاشة على طول من الزرار اللي تحته.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {quickLinks.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs font-medium text-foreground transition hover:border-primary/50 hover:text-primary"
                >
                  <link.icon className="h-3.5 w-3.5" />
                  {link.label}
                </Link>
              ))}
            </div>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <Card className="h-fit lg:sticky lg:top-4">
          <CardHeader>
            <CardTitle>الأجزاء</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 p-2">
            {sections.map((section) => {
              const isActive = section.id === active;
              return (
                <button
                  key={section.id}
                  type="button"
                  onClick={() => setActive(section.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded-md px-3 py-2 text-start text-xs transition',
                    isActive
                      ? 'bg-primary/15 font-semibold text-primary'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <section.icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{section.title}</span>
                </button>
              );
            })}
          </CardContent>
        </Card>

        {activeSection ? (
          <Card key={activeSection.id}>
            <CardHeader>
              <div className="flex items-start gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-md bg-primary/10 text-primary">
                  <activeSection.icon className="h-5 w-5" />
                </span>
                <div className="space-y-1">
                  <CardTitle className="text-base">{activeSection.title}</CardTitle>
                  <Link
                    to={activeSection.route}
                    className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                  >
                    افتح الشاشة
                    <RefreshCw className="h-3 w-3 rotate-90" />
                  </Link>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-foreground">إيه ده؟</h3>
                <p className="text-sm leading-7 text-muted-foreground">{activeSection.what}</p>
              </div>
              <div className="space-y-1">
                <h3 className="text-xs font-semibold text-foreground">امتى تستخدمه؟</h3>
                <p className="text-sm leading-7 text-muted-foreground">{activeSection.when}</p>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/40 p-4">
                <h3 className="text-xs font-semibold text-foreground">مثال حقيقي</h3>
                <p className="mt-1 text-xs text-muted-foreground">المشروع: {activeSection.example.project}</p>
                <ol className="mt-3 space-y-2">
                  {activeSection.example.steps.map((step, index) => (
                    <li key={step} className="flex gap-2 text-sm leading-7 text-foreground">
                      <span className="mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-primary/15 text-[10px] font-semibold text-primary">
                        {index + 1}
                      </span>
                      <span className="text-muted-foreground">{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
              {activeSection.outputs?.length ? (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold text-foreground">هتطلع بإيه؟</h3>
                  <div className="flex flex-wrap gap-2">
                    {activeSection.outputs.map((output) => (
                      <Badge key={output} tone="outline">
                        {output}
                      </Badge>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  );
}
