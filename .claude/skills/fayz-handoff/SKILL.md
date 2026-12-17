---
name: fayz-handoff
description: Fayz Market ishini keyingi Claude yoki Codex sessiyasida davom ettirish uchun qisqa checkpoint.
disable-model-invocation: true
---

Fayz Market bo‘yicha joriy ish holatini 15–25 qatorli Markdown checkpoint qilib yoz.

- Joriy faza, branch va oxirgi commit.
- Nima bitdi va qaysi fayllar o‘zgardi.
- Qaysi testlar o‘tdi, qaysilari o‘tmadi yoki bajarilmadi. To‘liq logni ko‘chirma.
- Qaysi ish bloklangan va keyingi eng muhim bitta qadam.
- Lokal, staging va production holatini alohida ko‘rsat. Deploy yoki flag holatini taxmin qilma.

Checkpointni FAYZ-HANDOFF.local.md nomi bilan loyiha ildiziga saqla. Agar yozish ruxsati bo‘lmasa, matnni chatda chiqar.
Kod, konfiguratsiya yoki production sozlamalariga tegma. Push, merge yoki deploy qilma. Maxfiy kalitlar va mijoz ma’lumotlarini yozma.