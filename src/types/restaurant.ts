export type Role = 'ADMIN' | 'COMENSAL';

export interface BrandPalette {
  espresso: string;      // #3B2314 - Marrón Espresso (Primary dark / text)
  colonialGreen: string; // #1F5E4B - Verde Colonial (Primary accent / buttons)
  terracotta: string;    // #B85A3A - Terracota Casona (Secondary accent / highlights)
  cream: string;         // #FAF6F0 - Crema Artesanal (Background)
  toastedGold: string;   // #D49A42 - Dorado Tostado (Badges / highlights)
}

export interface BackgroundMedia {
  type: 'image' | 'video';
  url: string;
}

export interface SiteConfig {
  heroTitle: string;
  tagline: string;
  essence: string;
  address: string;
  featuredTitle: string;
  menuTitle: string;
  orderButtonLabel: string;
  heroBackground: BackgroundMedia;
  pageBackgroundImage?: string;
}

export interface RestaurantIdentity {
  restaurant_id: string;
  name: string;
  tagline: string;
  city: string;
  address: string;
  sinceYear: number;
  essence: string;
  channel: 'Telegram Bot' | 'WhatsApp Business';
  adminPhoneWhitelist: string[];
  hours: {
    breakfast: string;
    cafeteria: string;
    kitchen: string;
  };
  palette: BrandPalette;
  siteConfig: SiteConfig;
  galleryPhotos: { file: string; label: string }[];
}

export interface MenuCategory {
  id: string;
  restaurant_id: string;
  name: string;
  subtitle?: string;
  order: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  category_id: string;
  name: string;
  description: string;
  price: number;
  available: boolean;
  featured: boolean;
  allergens: string[];
  tags: string[];
  photo?: string;
  video?: string;
}

export interface DailyPromo {
  id: string;
  restaurant_id: string;
  title: string;
  description: string;
  badge: string;
  active: boolean;
  updatedAt: string;
}

export interface OrderItem {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  notes?: string;
}

export type DeliveryMode = 'DOMICILIO' | 'MESA';

export interface Order {
  id: string;
  restaurant_id: string;
  deliveryMode: DeliveryMode;
  tableNumber?: string;
  deliveryAddress?: string;
  deliveryReference?: string;
  customerName: string;
  customerPhone?: string;
  channel: 'QR Web' | 'Telegram Bot' | 'WhatsApp';
  items: OrderItem[];
  total: number;
  status: 'RECIBIDO' | 'EN_PREPARACION' | 'LISTO' | 'ENTREGADO';
  createdAt: string;
}

export interface CustomerFeedback {
  id: string;
  restaurant_id: string;
  customerName: string;
  customerContact?: string;
  type: 'CALIFICACION' | 'QUEJA' | 'SUGERENCIA';
  serviceArea: 'Comida y Bebidas' | 'Atención al Cliente' | 'Entrega a Domicilio' | 'Ambiente';
  rating: number; // 1 to 5
  comment: string;
  status: 'NUEVO' | 'REVISADO';
  createdAt: string;
}

export interface HistorySnapshot {
  id: string;
  restaurant_id: string;
  action: string;
  actor: string;
  timestamp: string;
  dishesSnapshot: Dish[];
  categoriesSnapshot: MenuCategory[];
  promoSnapshot: DailyPromo;
  identitySnapshot: RestaurantIdentity;
}

export interface McpToolExecutionLog {
  id: string;
  timestamp: string;
  role: Role;
  toolName: string;
  input: Record<string, unknown>;
  success: boolean;
  message: string;
}

export interface TenantState {
  identity: RestaurantIdentity;
  categories: MenuCategory[];
  dishes: Dish[];
  promo: DailyPromo;
  orders: Order[];
  feedbacks: CustomerFeedback[];
  snapshots: HistorySnapshot[];
  mcpLogs: McpToolExecutionLog[];
}

export interface ChatBubble {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: string;
  attachmentUrl?: string;
  attachmentType?: 'image' | 'video';
}
