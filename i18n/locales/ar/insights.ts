// مسودة i18n (LLM) — مراجعة بشرية إلزامية قبل الاعتماد (frontend/docs/F25-i18n-multilingue.md). المصدر : i18n/locales/en — INSIGHTS (ar).
export const insights = {
    title: 'الرؤى',
    description:
        'قراءة منظمة للجلسة: العضلات، الحركة، مؤشر الإجهاد، توازن يسار/يمين والتقدم.',
    algorithmVersion: 'إصدار الخوارزمية {{version}}',
    side: {
        left: 'يسار',
        right: 'يمين',
    },
    sufficiency: {
        sufficient: 'بيانات كافية',
        limited: 'بيانات محدودة',
        insufficient: 'بيانات غير كافية',
    },
    insufficientMessage:
        'لا توجد بيانات كافية لحساب هذا المؤشر. لا يمكن أي تفسير.',
    errors: {
        notCompleted: 'لم تكتمل الجلسة بعد: ستكون الرؤى متاحة بمجرد انتهاء التحليل.',
        noRun: 'لا يتوفر أي تحليل لهذه الجلسة: لا يمكن حساب الرؤى.',
    },
    cards: {
        muscle: {
            title: 'النشاط العضلي',
            summary: 'القنوات الثلاث الأكثر نشاطًا في الجلسة، حسب متوسط RMS.',
            noMuscleDeclared: 'عضل غير مُعلَن',
            share: '{{value}} % من إجمالي أفضل 3',
        },
        movement: {
            title: 'الحركة',
            summary: 'التكرارات ومعايير IMU خلال الجلسة.',
            repetitionCount: 'عدد التكرارات',
            angularSpeedMean: 'متوسط السرعة الزاوية',
            accelNormMean: 'متوسط معيار التسارع',
            duration: 'المدة (s)',
        },
        fatigue: {
            title: 'مؤشر الإجهاد',
            summary:
                'مؤشر غير مباشر يعتمد على انحراف التردد الوسيط بين النصف الأول والنصف الثاني من الجلسة — وهو ليس قياسًا فسيولوجيًا.',
            drift: 'انحراف التردد الوسيط',
            directionLabel: 'اتجاه الانحراف',
            windowsUsed: 'النوافذ المحلَّلة (لكل نصف)',
            direction: {
                increase: 'انحراف تصاعدي',
                decrease: 'انحراف تنازلي',
                stable: 'مستقر',
            },
        },
        balance: {
            title: 'توازن يسار/يمين',
            summary: 'مقارنة يسار/يمين لعضلات الوضع المُعلَن.',
            left: 'يسار',
            right: 'يمين',
            diff: 'الفرق',
            notComparable:
                'لا تسمح هذه الجلسة بمقارنة الجانبين. لا يُعرض أي فرق رقمي.',
        },
        progress: {
            title: 'التقدم مقارنةً بالجلسة السابقة',
            summary: 'قابلية المقارنة مع أحدث جلسة محلَّلة.',
            level: 'قابلية المقارنة',
            noPrevious: 'لا توجد جلسة محلَّلة سابقة للمقارنة.',
            reasonsTitle: 'الأسباب',
        },
    },
    caveats: {
        setup_not_declared: 'الوضع غير مُعلَن: التحليلات المقارنة محدودة.',
        no_applicable_calibration: 'لا توجد معايرة قابلة للتطبيق: قيم غير معبَّر عنها في % MVC.',
        low_signal_quality: 'جودة الإشارة متدهورة على جزء من الجلسة.',
        artifact_sessions_present:
            'جلسة (جلسات) مُوسَمة بـ«تشويش»: مستثناة من المنحنى، يجب النظر إليها بحذر.',
        insufficient_windows: 'نوافذ زمنية غير كافية لحساب هذا المؤشر.',
        setup_not_detailed: 'الوضع غير مفصَّل: المواضع والمسافات غير مُعلَنة.',
        one_side_only: 'تم قياس جانب واحد فقط: لا يمكن حساب فرق يسار/يمين.',
        no_previous_session: 'لا توجد جلسة محلَّلة سابقة للمقارنة.',
        setup_not_declared_a: 'الجلسة أ: وضع غير مُعلَن.',
        setup_not_declared_b: 'الجلسة ب: وضع غير مُعلَن.',
        no_applicable_calibration_a:
            'الجلسة أ: لا توجد معايرة قابلة للتطبيق (قيم غير معبَّر عنها في % MVC).',
        no_applicable_calibration_b:
            'الجلسة ب: لا توجد معايرة قابلة للتطبيق (قيم غير معبَّر عنها في % MVC).',
        device_model_mismatch: 'أطرازات أجهزة مختلفة بين الجلستين.',
        no_analyzed_session: 'لا توجد جلسة محلَّلة خلال هذه الفترة.',
        unknown: 'تحفظ أبلغ به الخادم ({{code}}).',
    },
    assistant: {
        title: 'المساعد',
        description:
            'اطرح سؤالاً حول بيانات تدريبك: إجابات منظمة، وليس نصًا حرًا أبدًا.',
        disclaimer:
            'يساعدك هذا المساعد على قراءة قياساتك. وهو لا يقدم أي استشارة طبية.',
        privacyReminder: 'أنت تسأل عن بيانات {{name}}، وليس عن بياناتك.',
        placeholder: 'اطرح سؤالاً حول تدريبك…',
        submit: 'طرح السؤال',
        suggestionsTitle: 'أسئلة مقترحة',
        suggestion: {
            muscle_load: 'أي العضلات كانت الأكثر نشاطًا؟',
            activity_evolution: 'كيف تغيّر نشاطي؟',
            fatigue_trend: 'ما هو مستوى الإجهاد لديّ حاليًا؟',
            left_right_balance: 'هل توازني بين يسار/يمين جيد؟',
            general: 'لخّص آخر جلسة محلَّلة لديّ',
        },
        context: {
            label: 'سياق السؤال',
            session: 'هذه الجلسة',
            period: 'آخر 30 يومًا',
        },
        thinking: 'جارٍ تحليل سؤالك…',
        error: 'تعذّر معالجة سؤالك.',
        retry: 'إعادة المحاولة',
        unsupported:
            'أجيب فقط عن الأسئلة المتعلقة ببيانات تدريبك (العضلات، النشاط، مؤشر الإجهاد، توازن يسار/يمين).',
        medicalRefusal:
            'لا يمكنني الإجابة عن أسئلة الصحة أو الطب. أساعدك على قراءة قياساتك — لأي قلق طبي، يُرجى استشارة أخصائي رعاية صحية.',
        sourcesTitle: 'مصادر البيانات',
        source: {
            session: 'جلسة',
            insights: 'الرؤى',
            progress: 'التقدم',
            balance: 'التوازن',
            muscles: 'العضلات',
            fatigue: 'مؤشر الإجهاد',
            unknown: '{{source}}',
        },
        answers: {
            muscleLoad: 'العضلات الأكثر نشاطًا',
            activityEvolution: 'تطور النشاط',
            firstValue: 'أول قيمة',
            lastValue: 'آخر قيمة',
            delta: 'التغير',
            pointsCount: 'الجلسات المحلَّلة: {{count}}',
            fatigueTrend: 'اتجاه الإجهاد (مؤشر غير مباشر)',
            balance: 'توازن يسار/يمين',
            balancePeriod: 'الفترة: من {{start}} إلى {{end}}',
            general: 'ملخص آخر جلسة محلَّلة',
        },
    },
}