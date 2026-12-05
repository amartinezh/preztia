// Design system de PreztiaOS. Capa de presentación pura: sin dominio, sin contratos,
// sin fetch. Solo react-native + nativewind.

export * from "./tokens";
export * from "./format/money";
export * from "./format/date";

// Hooks de tema/layout
export { useColorScheme } from "./hooks/use-color-scheme";
export { useTheme } from "./hooks/use-theme";
export { useBreakpoint } from "./hooks/use-breakpoint";

// Primitivos
export { Text, type TextProps } from "./primitives/text";
export { Stack, Row, type StackProps } from "./primitives/stack";
export { Container, type ContainerProps } from "./primitives/container";

// Componentes
export { Button, type ButtonProps } from "./components/button";
export { ActionMenu, type ActionMenuItem, type ActionMenuProps } from "./components/action-menu";
export { placeMenu, type MenuPlacement, type WindowRect } from "./components/menu-placement";
export { Input, type InputProps } from "./components/input";
export { Field, type FieldProps } from "./components/field";
export { Card, type CardProps } from "./components/card";
export { Modal, type ModalProps } from "./components/modal";
export { Select, type SelectProps, type SelectOption } from "./components/select";
export { Switch, type SwitchProps } from "./components/switch";
export { Checkbox, type CheckboxProps } from "./components/checkbox";
export { Badge, type BadgeTone } from "./components/badge";
export { Spinner } from "./components/spinner";
export { Skeleton } from "./components/skeleton";
export { EmptyState, ErrorState } from "./components/states";
export { Banner } from "./components/banner";
export { ListItem, type ListItemProps } from "./components/list-item";
export { MoneyText, type MoneyTextProps } from "./components/money-text";
export { MoneyInput, type MoneyInputProps } from "./components/money-input";
export { ConfirmModal, type ConfirmModalProps } from "./components/confirm-modal";
export { DateField, type DateFieldProps, type DateQuickOption } from "./components/date-field";

// Feedback
export { ErrorBoundary } from "./feedback/error-boundary";
export { ToastProvider, useToast, type ToastInput, type ToastTone } from "./feedback/toast";
