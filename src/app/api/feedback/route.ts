import { NextResponse } from "next/server";

const DISABLED_RESPONSE = {
  ok: false,
  disabled: true,
  error:
    "تم إيقاف تخزين تقييمات الطلبات على الخادم في MENUZ v5.0 بالتزامن مع إيقاف حفظ الطلبات.",
};

export async function POST() {
  return NextResponse.json(DISABLED_RESPONSE, { status: 410 });
}

export async function GET() {
  return NextResponse.json(DISABLED_RESPONSE, { status: 410 });
}
