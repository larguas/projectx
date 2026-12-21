// Brouillon i18n (ar) — relecture humaine obligatoire avant validation (frontend/docs/F25-i18n-multilingue.md). Traduit de frontend/src/i18n/ext/en — INVITATIONS (ar).
export const invitations = {
  title: 'الدعوات المستلمة',
  description: 'اقترح الرياضيون منحك الوصول إلى بياناتهم.',
  columns: {
    scopes: 'الوصول المقترح',
    status: 'الحالة',
    expiresAt: 'ينتهي في',
  },
  noExpiry: 'بدون مهلة زمنية',
  from: 'دعوة من {{name}}',
  fromUnknown: 'دعوة مستلمة',
  acceptButton: 'قبول',
  accepting: 'جارٍ القبول…',
  accepted: 'تمت الدعوة: يظهر هذا الرياضي الآن في «رياضياتي».',
  denyButton: 'رفض',
  denying: 'جارٍ الرفض…',
  denied: 'تم رفض الدعوة.',
  expiredNote: 'انتهت صلاحية هذه الدعوة ولا يمكن قبولها بعد الآن.',
  emptyTitle: 'لا توجد دعوات بعد',
  emptyMessage: 'عندما يشارك رياضي بياناته معك، ستظهر الدعوة هنا.',
  errors: {
    grantExpired: 'انتهت صلاحية هذه الدعوة. اطلب من الرياضي إنشاء مشاركة جديدة.',
    notFound: 'هذه الدعوة لم تعد موجودة.',
    forbidden: 'لا يمكنك معالجة هذه الدعوة.',
    conflict: 'تمت معالجة هذه الدعوة بالفعل.',
  },
}
