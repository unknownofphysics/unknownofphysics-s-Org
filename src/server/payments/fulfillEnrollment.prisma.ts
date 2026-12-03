/**
 * Reference Prisma ORM + PostgreSQL atomic transaction implementation of fulfillEnrollment.
 * Use this module when deploying with PrismaClient against PostgreSQL.
 */
export interface PrismaFulfillInput {
  gatewayTransactionId: string;
  paidAmount: number;
  currency: string;
  bkashPaymentId?: string;
  sslTranId?: string;
  source: string;
  rawGatewayPayload?: Record<string, unknown>;
}

export async function fulfillEnrollmentWithPrisma(
  prisma: any,
  orderId: string,
  input: PrismaFulfillInput
) {
  return prisma.$transaction(async (tx: any) => {
    const order = await tx.paymentOrder.findUnique({
      where: { id: orderId },
      include: { enrollment: true },
    });

    if (!order) {
      throw new Error(`PaymentOrder not found: ${orderId}`);
    }

    // Idempotency guard for duplicate webhooks / IPN + redirect races
    if (order.status === 'SUCCESS') {
      const existingEnrollment = await tx.enrollment.findUnique({
        where: {
          userId_courseId: {
            userId: order.userId,
            courseId: order.courseId,
          },
        },
      });

      if (existingEnrollment?.status === 'ACTIVE') {
        await tx.auditLog.create({
          data: {
            orderId: order.id,
            userId: order.userId,
            event: 'DUPLICATE_FULFILLMENT_IGNORED',
            details: {
              source: input.source,
              gatewayTransactionId: input.gatewayTransactionId,
            },
          },
        });
        return { alreadyFulfilled: true, order, enrollment: existingEnrollment };
      }
    }

    if (order.status === 'REFUNDED') {
      throw new Error(`Cannot fulfill refunded order: ${order.id}`);
    }

    if (input.currency.toUpperCase() !== 'BDT') {
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'FAILED' },
      });
      throw new Error(`Invalid currency: ${input.currency}`);
    }

    if (Math.abs(Number(input.paidAmount) - Number(order.amount)) > 0.01) {
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'FAILED' },
      });
      await tx.auditLog.create({
        data: {
          orderId: order.id,
          userId: order.userId,
          event: 'AMOUNT_MISMATCH',
          details: { expected: Number(order.amount), received: input.paidAmount },
        },
      });
      throw new Error('Payment amount mismatch');
    }

    const updatedOrder = await tx.paymentOrder.update({
      where: { id: order.id },
      data: {
        status: 'SUCCESS',
        gatewayTransactionId: input.gatewayTransactionId,
        ...(input.bkashPaymentId ? { bkashPaymentId: input.bkashPaymentId } : {}),
        ...(input.sslTranId ? { sslTranId: input.sslTranId } : {}),
        metadata: {
          ...(typeof order.metadata === 'object' && order.metadata ? order.metadata : {}),
          fulfilledVia: input.source,
          gatewayResponse: input.rawGatewayPayload ?? {},
        },
      },
    });

    const enrollment = await tx.enrollment.upsert({
      where: {
        userId_courseId: {
          userId: order.userId,
          courseId: order.courseId,
        },
      },
      update: {
        status: 'ACTIVE',
        orderId: order.id,
      },
      create: {
        userId: order.userId,
        courseId: order.courseId,
        orderId: order.id,
        status: 'ACTIVE',
      },
    });

    await tx.auditLog.create({
      data: {
        orderId: order.id,
        userId: order.userId,
        event: 'ENROLLMENT_FULFILLED',
        details: {
          gateway: order.gateway,
          gatewayTransactionId: input.gatewayTransactionId,
          enrollmentId: enrollment.id,
          source: input.source,
        },
      },
    });

    return { alreadyFulfilled: false, order: updatedOrder, enrollment };
  });
}
