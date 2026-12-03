import { supabase, signInWithGoogle } from './supabase';

export async function enrollInCourse(course: { id: string, title: string }) {
  if (!supabase) {
    throw new Error("Supabase is not configured yet.");
  }
  const { data: { user } } = await supabase.auth.getUser();

  // 1. Automatic Login if not logged in
  if (!user) {
    try {
      await signInWithGoogle();
      return { status: 'SUCCESS', message: "Logged in! Please click enroll again." };
    } catch (error: any) {
      console.error("Login failed:", error);
      throw new Error("Login required to enroll.");
    }
  }

  try {
    // 2. Check for existing enrollment
    const { data: existing, error: checkError } = await supabase
      .from('enrollments')
      .select('*')
      .eq('user_id', user.id)
      .eq('course_id', course.id);

    if (checkError) throw checkError;

    if (existing && existing.length > 0) {
      return { status: 'EXISTING', message: "You are already enrolled in this course!" };
    }

    // 3. Create new enrollment
    const { error: insertError } = await supabase
      .from('enrollments')
      .insert({
        user_id: user.id,
        user_email: user.email,
        course_id: course.id,
        course_title: course.title,
        status: 'ACTIVE'
      });

    if (insertError) throw insertError;

    return { status: 'SUCCESS', message: "Successfully enrolled in the course!" };
  } catch (error) {
    console.error("Enrollment failed:", error);
    throw error;
  }
}

export async function submitPaymentRequest(data: {
  courseId: string;
  courseTitle: string;
  price: string;
  paymentMethod: 'bkash' | 'nagad' | 'rocket';
  transactionId: string;
  senderNumber: string;
}) {
  if (!supabase) {
    throw new Error("Supabase is not configured yet.");
  }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Auth required");

  try {
    const { error } = await supabase
      .from('payment_requests')
      .insert({
        course_id: data.courseId,
        course_title: data.courseTitle,
        price: data.price,
        payment_method: data.paymentMethod,
        transaction_id: data.transactionId,
        sender_number: data.senderNumber,
        user_id: user.id,
        user_name: user.user_metadata?.full_name || user.user_metadata?.name || user.email?.split('@')[0],
        user_email: user.email,
        status: 'PENDING'
      });

    if (error) throw error;

    return { status: 'SUCCESS', message: "Payment request submitted. Admin will verify shortly." };
  } catch (error) {
    console.error("Payment submission failed:", error);
    throw error;
  }
}
