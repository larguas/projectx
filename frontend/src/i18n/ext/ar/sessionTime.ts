// Extension web — namespaces non partagés. Source : frontend/src/i18n/fr + mobile/src/i18n/locales/fr — SESSION TIME (ar).
export const sessionTime = {
  title: 'تحليل الوقت',
  description:
    'وقت العمل والراحة والفعلي مقابل المستهدف لكل مجموعة أو جولة — تقيسها الجلسة الموجهة. القيم غير المقاسة تظهر بـ « — ».',
  empty: 'لم يتم اعتماد أي مجموعة: تُقاس الساعة والراحة مجموعة بمجموعة في الجلسة الموجهة.',
  nothingMeasured:
    'لم يُقَس أي وقت في هذه الجلسة — المجموعات التي اعتُمدت دون بدء أو راحة لا تحمل ساعة ولا راحة.',
  notMeasured: 'غير مقاس',
  kpis: {
    work: 'وقت العمل',
    rest: 'إجمالي الراحة',
    ratio: 'نسبة العمل إلى الراحة',
    ratioValue: '1 : {{rest}}',
    restOnTarget: 'راحات مستوفاة',
    restOnTargetValue: '{{on}}/{{total}}',
    restOnTargetHint: 'ضمن ±15 ثانية من المستهدف',
    restNotMeasured: 'الراحة غير مقاسة',
  },
  charts: {
    workRestTitle: 'العمل والراحة لكل مجموعة',
    workRestHint:
      'أعمدة مكدسة: وقت العمل ثم الراحة المأخوذة فعليًا. التلميح يبيّن الراحة الموصى بها.',
    work: 'العمل',
    restTaken: 'الراحة المأخوذة',
    restPrescribed: 'الراحة الموصى بها',
    adherenceTitle: 'الراحة الموصى بها مقابل المأخوذة',
    adherenceHint: 'أي فارق يتجاوز ±15 ثانية عن المستهدف يشير إلى راحة مقصّرة أو مطوّلة.',
    gapLabel: 'الفارق',
    targetRepsTitle: 'التكرارات لكل مجموعة',
    targetSecondsTitle: 'الثواني المحققة لكل مجموعة',
    targetHint: 'الفعلي المعتمد (أعمدة) مقابل المستهدف (خط منقّط) — المنحنى يتبع التعب.',
    actual: 'الفعلي',
    target: 'المستهدف',
    paceTitle: 'إيقاع الجلسة',
    paceHint:
      'مدة كل مجموعة بترتيبها: تباطؤ الإيقاع نهاية الجلسة مؤشر غير مباشر على التعب — وليس قياسًا فسيولوجيًا.',
    pace: 'المدة',
    segmentSet: 'المجموعة {{n}}',
    segmentRound: 'الجولة {{n}}',
  },
}
