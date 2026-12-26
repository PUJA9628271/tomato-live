export async function answerSupportQuery(redis, { orderId, question }) {
  const order = orderId ? await redis.hgetall(`order:${orderId}`) : null;
  const offer = orderId ? await redis.hgetall(`offer:${orderId}`) : null;
  const q = (question || "").toLowerCase();

  if (!order || !order.status) {
    return {
      answer: "Order record abhi nahi mila. Kripya valid orderId check karein ya support se sampark karein.",
      orderId: orderId || null
    };
  }

  if (q.includes("rider") || q.includes("late") || q.includes("where")) {
    if (order.riderId) {
      return {
        answer: `Aapka order ${orderId} abhi ${order.status} state mein hai aur rider ${order.riderId} ko assign hai.`,
        orderId,
        status: order.status,
        riderId: order.riderId
      };
    }
    return {
      answer: offer?.riderId
        ? `Order ${orderId} ka offer abhi rider ${order.riderId} ko bheja gaya hai.`
        : `Order ${orderId} abhi ${order.status} hai aur nearest rider ke liye dispatch queue mein hai.`,
      orderId,
      status: order.status
    };
  }

  return {
    answer: `Order ${orderId} ka current status ${order.status} hai.`,
    orderId,
    status: order.status,
    riderId: order.riderId || null
  };
}