// مسودة i18n (LLM) — مراجعة بشرية إلزامية قبل الاعتماد (frontend/docs/F25-i18n-multilingue.md). المصدر : i18n/locales/en — ANALYTICS (ar).
export const analytics = {
    side: {
        left: 'يسار',
        right: 'يمين',
    },
    imuLabel: 'IMU',
    header: {
        algorithmVersion: 'الخوارزمية v{{version}}',
        processedAt: 'معالج في {{date}}',
    },
    runSelector: {
        ariaLabel: 'اختر تحليلًا من السجل',
        pinned: 'مثبَّت',
        triggerAuto: 'تلقائي',
        triggerUser: 'إعادة معالجة يدوية',
    },
    running: {
        title: 'التحليل جارٍ…',
        message:
            'تتم معالجة الجلسة. ستظهر المؤشرات بمجرد انتهائها؛ يمكنك متابعة الحالة من هذا التبويب.',
    },
    pending: {
        title: 'التحليل قيد الانتظار…',
        message: 'تم تسجيل الجلسة: ستبدأ المعالجة قريبًا.',
    },
    failed: {
        title: 'فشل التحليل',
        defaultMessage:
            'فشلت معالجة الجلسة دون رسالة محددة. يمكنك إعادة تشغيل إعادة المعالجة.',
        retry: 'إعادة تشغيل إعادة المعالجة',
    },
    noRuns: {
        title: 'لا يوجد تحليل لهذه الجلسة',
        message:
            'لم تُنتج هذه الجلسة بعد أي نتائج تحليل (جلسة غير مكتملة أو غير معالجة).',
    },
    loadingTitle: 'جارٍ تحميل التحليل…',
    metrics: {
        rms: {
            label: 'RMS',
            description: 'الجذر التربيعي لمتوسط المربعات — السعة الإجمالية للنشاط العضلي.',
        },
        mav: {
            label: 'MAV',
            description: 'متوسط القيمة المطلقة — متوسط سعة الإشارة خلال الجلسة.',
        },
        iemg: {
            label: 'iEMG',
            description:
                'EMG متكاملة — نشاط متراكم مع الزمن، حساس لحجم التنشيط.',
        },
        peak: {
            label: 'Peak',
            description: 'أقصى سعة قمة بلغت خلال الجلسة.',
        },
        mean_frequency: {
            label: 'التردد المتوسط',
            description: 'التردد المتوسط لطيف الإشارة.',
        },
        median_frequency: {
            label: 'التردد الوسيط',
            description:
                'مؤشر غير مباشر يُتتبَّع غالبًا لملاحظة الإجهاد؛ وهو ليس قياسًا فسيولوجيًا.',
        },
        zero_crossing: {
            label: 'اجتياز الصفر',
            description: 'عدد اجتيارات الصفر في الثانية — مرتبط بتردد الإشارة.',
        },
        waveform_length: {
            label: 'طول الموجة',
            description:
                'مجموع الفروق المطلقة بين العينات المتتالية — الشكل الإجمالي للإشارة.',
        },
        active_duration: {
            label: 'المدة النشطة',
            description: 'الزمن الإجمالي الذي كانت فيه هذه القناة نشطة.',
        },
        activation_ratio: {
            label: 'نسبة التنشيط',
            description: 'نسبة الجلسة التي كان فيها العضل نشطًا.',
        },
        repetition_count: {
            label: 'التكرارات',
            description: 'عدد التكرارات المكتشفة؛ التعليقات اليدوية لها الأولوية.',
        },
    },
    quality: {
        title: 'جودة الإشارة',
        score: 'النتيجة {{score}}/100',
        good: 'جودة إشارة جيدة إجمالًا.',
        degraded: 'جودة متدهورة على جزء من الجلسة.',
        poor: 'جودة غير كافية: يجب تفسير المؤشرات بحذر.',
        alertsTitle: 'التنبيهات',
        rangesTitle: 'النطاقات الإشكالية',
    },
    provenance: {
        trigger: 'التتبع',
        title: 'تتبع المعالجة',
        description:
            'المعلمات والسياق المسجَّلان بواسطة الخادم لهذه التشغيلة — لا يُعاد حساب أي شيء على جانب العميل.',
        algorithmVersion: 'إصدار الخوارزمية',
        filters: 'التصفية',
        sampleRate: 'معدل أخذ العينات',
        deviceModel: 'طراز الجهاز',
        calibration: 'المعايرة',
        setup: 'الوضع',
        protocolVersion: 'إصدار البروتوكول',
        processedAt: 'تاريخ المعالجة',
        notAvailable: 'غير متوفر',
    },
    reprocess: {
        trigger: 'إعادة المعالجة',
        title: 'إعادة معالجة الجلسة',
        description:
            'تبدأ تشغيلة جديدة بالمعلمات أدناه؛ وتُحفظ التحليلات السابقة.',
        mvcWindowLabel: 'النافذة المنزلقة MVC (ms)',
        mvcWindowDescription:
            'طول النافذة المستخدمة لمرجع MVC (الافتراضي في الخادم: 500 ms).',
        errors: {
            mvcWindowRequired: 'أدخل مدة بالمللي ثانية.',
            mvcWindowInt: 'المتوقع عدد صحيح.',
            mvcWindowMin: 'الحد الأدنى: 100 ms.',
            mvcWindowMax: 'الحد الأقصى: 2000 ms.',
        },
        submit: 'بدء إعادة المعالجة',
        submitting: 'جارٍ البدء…',
        success: 'بدأت إعادة المعالجة.',
    },
    table: {
        title: 'المؤشرات التفصيلية',
        exportCsv: 'تصدير CSV',
        channel: 'العضل / الجانب',
        metric: 'المؤشر',
        value: 'القيمة',
        unit: 'الوحدة',
        mvc: '% MVC',
    },
    caveats: {
        setup_not_declared: 'الوضع غير مُعلَن: التحليلات المقارنة محدودة.',
        no_applicable_calibration: 'لا توجد معايرة قابلة للتطبيق: قيم غير معبَّر عنها في % MVC.',
        low_signal_quality: 'جودة الإشارة متدهورة على جزء من الجلسة.',
        bandpass_disabled:
            'مرشح النطاق معطَّل: معدل أخذ العينات منخفض جدًا للمرشح الافتراضي — السمات الطيفية غير محسوبة.',
        unknown: 'تحفظ أبلغ به الخادم ({{code}}).',
    },
}