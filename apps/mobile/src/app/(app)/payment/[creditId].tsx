import { useLocalSearchParams } from "expo-router";

import { RegisterPaymentScreen } from "@/features/payments/screens/register-payment-screen";

export default function RegisterPaymentRoute() {
  // `through`: cuota tocada en el cronograma (atajo); el monto lo calcula la pantalla con datos frescos.
  const { creditId, through } = useLocalSearchParams<{ creditId: string; through?: string }>();
  const throughSeq = through ? Number.parseInt(through, 10) : NaN;
  return (
    <RegisterPaymentScreen
      creditId={creditId}
      {...(Number.isInteger(throughSeq) && throughSeq > 0 ? { throughSeq } : {})}
    />
  );
}
