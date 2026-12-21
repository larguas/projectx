// مسودة i18n (LLM) — مراجعة بشرية إلزامية قبل الاعتماد (frontend/docs/F25-i18n-multilingue.md). المصدر : i18n/locales/en — SIGNALS (ar).
export const signals = {
    resize: {
        ariaLabel: 'تغيير ارتفاع الرسم البياني',
    },
    resolution: {
        indicator: 'عرض مُختزل: الحد الأدنى/الأقصى لكل بكسل ({{count}} فئة)',
    },
    range: {
        duration: 'المدة {{duration}}',
    },
    layers: {
        ariaLabel: 'الطبقات والقنوات المراد عرضها',
        all: 'الكل',
        none: 'لا شيء',
        overlay: 'تراكب القنوات',
        normalize: 'تطبيع المحور (÷ الحد الأقصى لكل قناة)',
        normalizeWarning:
            'تصبح السعات قابلة للمقارنة بين القنوات؛ لم تعد القيم المطلقة ممثَّلة.',
    },
    dataTypes: {
        emg_raw: 'EMG خام',
        emg_rectified: 'EMG مُقوَّم',
        emg_envelope: 'غلاف EMG',
        imu_accel: 'التسارع (IMU)',
        imu_gyro: 'الجيروسكوب (IMU)',
    },
    annotations: {
        title: 'التعليقات',
        set_start: 'بداية المجموعة',
        set_end: 'نهاية المجموعة',
        rep_start: 'بداية التكرار',
        rep_end: 'نهاية التكرار',
        note: 'ملاحظة',
        artifact: 'تشويش',
        sync_pulse: 'نبضة المزامنة',
    },
    states: {
        refreshing: 'جارٍ تحديث الإشارات…',
        notCompletedTitle: 'الإشارات غير متاحة',
        notCompletedMessage:
            'تُعرض الإشارات أثناء التسجيل وبعد اكتمال الجلسة. هذه الجلسة ليس لديها تسجيل قابل للاستخدام (مُنشأة، أو ملغاة، أو فاشلة).',
        noDataTitle: 'لا توجد إشارات مسجلة',
        noDataMessage: 'لا تحتوي هذه الجلسة على تدفقات بيانات للعرض.',
        channelUnavailable: 'البيانات غير متاحة لهذه القناة.',
        waitingFirstDataTitle: 'في انتظار أول الكتل…',
        waitingFirstDataMessage:
            'ستظهر الإشارة هنا بمجرد استلام البيانات أثناء التسجيل.',
    },
    plot: {
        ariaLabel:
            'رسم البياني للإشارة {{label}} — مفاتيح الأسهم: تحريك المؤشر، عجلة الفأرة أو +/−: تقريب، Shift + سحب: تحريك النافذة، نقر مزدوج أو Escape: إعادة التعيين',
    },
    minimap: {
        ariaLabel:
            'نظرة عامة على الجلسة — مفاتيح الأسهم: تحريك النافذة، +/−: تقريب، Home/End: البداية أو النهاية، Escape: الجلسة كاملة',
    },
    export: {
        button: 'تصدير كـ PNG',
    },
    devices: {
        title: 'محاذاة متعددة الأجهزة (إزاحات الساعة)',
        offset: '{{name}}: {{offset}} ms',
    },
    summary: {
        label: 'ملخص الإشارات المعروضة',
        channel:
            '{{label}}: الحد الأدنى {{min}}، الحد الأقصى {{max}}{{unitsPart}} خلال مدة {{duration}}.',
        unitsPart: ' ({{units}})',
    },
}