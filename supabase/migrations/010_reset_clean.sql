-- ====================================================================
-- ZAPARKUI — Clean reset of public schema (matches frontend exactly)
-- ====================================================================
-- Drops contaminated tables (delivery + travel + broken reviews/favorites)
-- and recreates the 6 Zaparkui tables with correct columns, RLS, triggers.
-- All tables are empty (0 rows), so this loses no data.
-- ====================================================================

-- --------------------------------------------------------------------
-- 1. Drop all contaminated / broken tables
-- --------------------------------------------------------------------
DROP TABLE IF EXISTS public.restaurant_admins CASCADE;
DROP TABLE IF EXISTS public.grocery_order_items CASCADE;
DROP TABLE IF EXISTS public.grocery_categories CASCADE;
DROP TABLE IF EXISTS public.grocery_stores CASCADE;
DROP TABLE IF EXISTS public.products CASCADE;
DROP TABLE IF EXISTS public.order_status_history CASCADE;
DROP TABLE IF EXISTS public.order_items CASCADE;
DROP TABLE IF EXISTS public.orders CASCADE;
DROP TABLE IF EXISTS public.menu_items CASCADE;
DROP TABLE IF EXISTS public.categories CASCADE;
DROP TABLE IF EXISTS public.restaurants CASCADE;
DROP TABLE IF EXISTS public.user_roles CASCADE;
DROP TABLE IF EXISTS public.roles CASCADE;
DROP TABLE IF EXISTS public.courier_stats CASCADE;
DROP TABLE IF EXISTS public.courier_earnings CASCADE;
DROP TABLE IF EXISTS public.courier_orders CASCADE;
DROP TABLE IF EXISTS public.couriers CASCADE;
DROP TABLE IF EXISTS public.addresses CASCADE;
DROP TABLE IF EXISTS public.cities CASCADE;
DROP TABLE IF EXISTS public.coupons CASCADE;
DROP TABLE IF EXISTS public.users CASCADE;
DROP TABLE IF EXISTS public.travel_bookings CASCADE;
DROP TABLE IF EXISTS public.partner_cars CASCADE;
DROP TABLE IF EXISTS public.partner_locations CASCADE;
DROP TABLE IF EXISTS public.rental_partners CASCADE;
DROP TABLE IF EXISTS public.travel_destinations CASCADE;
DROP TABLE IF EXISTS public.car_storage CASCADE;
DROP TABLE IF EXISTS public.legacy_parking_reviews CASCADE;
DROP TABLE IF EXISTS public.legacy_parking_favorites CASCADE;
DROP TABLE IF EXISTS public.reviews CASCADE;
DROP TABLE IF EXISTS public.favorites CASCADE;
DROP TABLE IF EXISTS public.bookings CASCADE;
DROP TABLE IF EXISTS public.parkings CASCADE;
DROP TABLE IF EXISTS public.promotions CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;

-- --------------------------------------------------------------------
-- 2. profiles
-- --------------------------------------------------------------------
CREATE TABLE public.profiles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  auth_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  name TEXT,
  phone TEXT,
  role TEXT DEFAULT 'user' CHECK (role IN ('user', 'moderator', 'admin')),
  is_blocked BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- --------------------------------------------------------------------
-- 3. parkings (owner_email added — frontend reads/writes it)
-- --------------------------------------------------------------------
CREATE TABLE public.parkings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  address TEXT NOT NULL,
  price INTEGER NOT NULL CHECK (price > 0),
  spots INTEGER NOT NULL CHECK (spots > 0),
  image TEXT,
  images TEXT[] DEFAULT '{}',
  description TEXT,
  district TEXT,
  metro TEXT,
  parking_type TEXT DEFAULT 'underground' CHECK (parking_type IN ('ground', 'underground', 'roof', 'covered')),
  amenities TEXT[] DEFAULT '{}',
  latitude DECIMAL(10, 8),
  longitude DECIMAL(11, 8),
  rating DECIMAL(3, 2) DEFAULT 0,
  review_count INTEGER DEFAULT 0,
  owner_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  owner_email TEXT,
  is_active BOOLEAN DEFAULT true,
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'pending')),
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- --------------------------------------------------------------------
-- 4. bookings (spots added — frontend availability check selects it)
-- --------------------------------------------------------------------
CREATE TABLE public.bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parking_id UUID NOT NULL REFERENCES public.parkings(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'active', 'cancelled', 'completed')),
  booking_type TEXT DEFAULT 'daily' CHECK (booking_type IN ('hourly', 'daily', 'monthly')),
  car_brand TEXT,
  car_model TEXT,
  car_number TEXT,
  total_price INTEGER,
  payment_status TEXT DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'refunded')),
  payment_method TEXT,
  payment_id TEXT,
  notes TEXT,
  start_time TIME,
  end_time TIME,
  qr_code TEXT,
  spots INTEGER,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- --------------------------------------------------------------------
-- 5. reviews (correct parking-based schema)
-- --------------------------------------------------------------------
CREATE TABLE public.reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  parking_id UUID NOT NULL REFERENCES public.parkings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK (rating >= 1 AND rating <= 5),
  comment TEXT,
  status TEXT DEFAULT 'approved' CHECK (status IN ('pending', 'approved', 'rejected')),
  admin_comment TEXT,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- --------------------------------------------------------------------
-- 6. favorites (correct parking-based schema)
-- --------------------------------------------------------------------
CREATE TABLE public.favorites (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  parking_id UUID NOT NULL REFERENCES public.parkings(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT now(),
  UNIQUE (user_id, parking_id)
);

-- --------------------------------------------------------------------
-- 7. promotions
-- --------------------------------------------------------------------
CREATE TABLE public.promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT,
  description TEXT,
  image_url TEXT,
  link_url TEXT,
  link_text TEXT DEFAULT 'Подробнее',
  bg_color TEXT DEFAULT '#2563eb',
  text_color TEXT DEFAULT '#ffffff',
  is_active BOOLEAN DEFAULT true,
  sort_order INTEGER DEFAULT 0,
  starts_at TIMESTAMPTZ DEFAULT now(),
  ends_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now(),
  updated_at TIMESTAMPTZ DEFAULT now()
);

-- --------------------------------------------------------------------
-- 8. Indexes
-- --------------------------------------------------------------------
CREATE INDEX idx_profiles_email ON public.profiles(email);
CREATE INDEX idx_profiles_auth ON public.profiles(auth_id);
CREATE INDEX idx_parkings_owner ON public.parkings(owner_id);
CREATE INDEX idx_parkings_price ON public.parkings(price);
CREATE INDEX idx_parkings_is_active ON public.parkings(is_active);
CREATE INDEX idx_bookings_user ON public.bookings(user_id);
CREATE INDEX idx_bookings_parking ON public.bookings(parking_id);
CREATE INDEX idx_bookings_dates ON public.bookings(start_date, end_date);
CREATE INDEX idx_reviews_parking ON public.reviews(parking_id);
CREATE INDEX idx_favorites_user ON public.favorites(user_id);
CREATE INDEX idx_promotions_active ON public.promotions(is_active);

-- --------------------------------------------------------------------
-- 9. Admin helper functions (SECURITY DEFINER, avoid RLS recursion)
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE auth_id = auth.uid() AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_moderator()
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE auth_id = auth.uid() AND role IN ('admin', 'moderator')
  );
$$;

GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_admin_or_moderator() TO anon, authenticated;

-- --------------------------------------------------------------------
-- 10. updated_at trigger
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER trg_parkings_updated_at BEFORE UPDATE ON public.parkings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER trg_bookings_updated_at BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER trg_reviews_updated_at BEFORE UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();
CREATE TRIGGER trg_promotions_updated_at BEFORE UPDATE ON public.promotions FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- --------------------------------------------------------------------
-- 11. Rating recompute trigger
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_parking_rating()
RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    UPDATE public.parkings SET
      rating = COALESCE((SELECT round(avg(rating)::numeric, 2) FROM public.reviews WHERE parking_id = OLD.parking_id AND status = 'approved'), 0),
      review_count = (SELECT count(*) FROM public.reviews WHERE parking_id = OLD.parking_id AND status = 'approved')
    WHERE id = OLD.parking_id;
    RETURN OLD;
  ELSE
    UPDATE public.parkings SET
      rating = COALESCE((SELECT round(avg(rating)::numeric, 2) FROM public.reviews WHERE parking_id = NEW.parking_id AND status = 'approved'), 0),
      review_count = (SELECT count(*) FROM public.reviews WHERE parking_id = NEW.parking_id AND status = 'approved')
    WHERE id = NEW.parking_id;
    RETURN NEW;
  END IF;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE TRIGGER trg_reviews_rating AFTER INSERT OR UPDATE OR DELETE ON public.reviews FOR EACH ROW EXECUTE FUNCTION public.update_parking_rating();

-- --------------------------------------------------------------------
-- 12. Auto-create profile on signup
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_profile()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (auth_id, email, name)
  VALUES (NEW.id, NEW.email, NEW.raw_user_meta_data->>'name')
  ON CONFLICT (auth_id) DO UPDATE SET
    name = EXCLUDED.name,
    email = EXCLUDED.email;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION public.handle_new_profile();

-- --------------------------------------------------------------------
-- 13. Hardening: prevent self privilege escalation on profiles
-- --------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prevent_profile_system_column_changes()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() AND (
    NEW.id IS DISTINCT FROM OLD.id OR
    NEW.auth_id IS DISTINCT FROM OLD.auth_id OR
    NEW.role IS DISTINCT FROM OLD.role OR
    NEW.is_blocked IS DISTINCT FROM OLD.is_blocked OR
    NEW.created_at IS DISTINCT FROM OLD.created_at
  ) THEN
    RAISE EXCEPTION 'System profile fields can only be changed by an administrator';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS protect_profile_system_columns ON public.profiles;
CREATE TRIGGER protect_profile_system_columns BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.prevent_profile_system_column_changes();

-- --------------------------------------------------------------------
-- 14. RLS
-- --------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.parkings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.favorites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.promotions ENABLE ROW LEVEL SECURITY;

-- profiles
CREATE POLICY "Users can read own profile" ON public.profiles FOR SELECT USING (auth.uid() = auth_id);
CREATE POLICY "Users can insert own profile" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = auth_id);
CREATE POLICY "Users can update own profile" ON public.profiles FOR UPDATE USING (auth.uid() = auth_id) WITH CHECK (auth.uid() = auth_id);
CREATE POLICY "Admins can view all users" ON public.profiles FOR SELECT USING (public.is_admin());
CREATE POLICY "Admins can update any user" ON public.profiles FOR UPDATE USING (public.is_admin());

-- parkings
CREATE POLICY "Anyone can view active parkings" ON public.parkings FOR SELECT USING (is_active = true);
CREATE POLICY "Authenticated can insert parking" ON public.parkings FOR INSERT WITH CHECK (auth.uid() = owner_id);
CREATE POLICY "Owner can update parking" ON public.parkings FOR UPDATE USING (auth.uid() = owner_id);
CREATE POLICY "Owner can delete parking" ON public.parkings FOR DELETE USING (auth.uid() = owner_id);
CREATE POLICY "Admins can view all parkings" ON public.parkings FOR SELECT USING (public.is_admin_or_moderator());
CREATE POLICY "Admins can create parking" ON public.parkings FOR INSERT WITH CHECK (public.is_admin());
CREATE POLICY "Admins can update any parking" ON public.parkings FOR UPDATE USING (public.is_admin());
CREATE POLICY "Admins can delete any parking" ON public.parkings FOR DELETE USING (public.is_admin());

-- bookings
CREATE POLICY "Users can view own bookings" ON public.bookings FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can create booking" ON public.bookings FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Users can update own booking" ON public.bookings FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "Admins can view all bookings" ON public.bookings FOR SELECT USING (public.is_admin_or_moderator());
CREATE POLICY "Admins can update any booking" ON public.bookings FOR UPDATE USING (public.is_admin_or_moderator());

-- reviews
CREATE POLICY "Anyone can view reviews" ON public.reviews FOR SELECT USING (true);
CREATE POLICY "Users can create review" ON public.reviews FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Admins can manage reviews" ON public.reviews FOR ALL USING (public.is_admin_or_moderator());

-- favorites
CREATE POLICY "Users can view own favorites" ON public.favorites FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "Users can manage own favorites" ON public.favorites FOR ALL USING (auth.uid() = user_id);

-- promotions
CREATE POLICY "Public can view active promotions" ON public.promotions FOR SELECT USING (is_active = true AND starts_at <= now() AND (ends_at IS NULL OR ends_at >= now()));
CREATE POLICY "Admins can view all promotions" ON public.promotions FOR SELECT USING (public.is_admin_or_moderator());
CREATE POLICY "Admins can create promotions" ON public.promotions FOR INSERT WITH CHECK (public.is_admin_or_moderator());
CREATE POLICY "Admins can update promotions" ON public.promotions FOR UPDATE USING (public.is_admin_or_moderator());
CREATE POLICY "Admins can delete promotions" ON public.promotions FOR DELETE USING (public.is_admin_or_moderator());

-- --------------------------------------------------------------------
-- 15. Seed: 6 parkings
-- --------------------------------------------------------------------
INSERT INTO public.parkings (title, address, price, spots, image, images, description, district, metro, parking_type, amenities, latitude, longitude, rating, review_count) VALUES
('ЖК Северный', 'Москва, ул. Ленина, 25', 8000, 5, 'https://images.unsplash.com/photo-1590674899484-d5640f854abd?w=800&q=80', ARRAY['https://images.unsplash.com/photo-1590674899484-d5640f854abd?w=800&q=80','https://images.unsplash.com/photo-1576826962401-62b0e8b3f79d?w=800&q=80'], 'Открытая парковка с охраной, видеонаблюдением и электрозарядками.', 'Северный', 'Петровско-Разумовская', 'ground', ARRAY['Охрана','Видеонаблюдение','Электрозарядка'], 55.8036, 37.5611, 4.5, 23),
('ЖК Парковый', 'Москва, пр-т Мира, 42', 12000, 2, 'https://images.unsplash.com/photo-1626104307021-e5f6d2da70f6?w=800&q=80', ARRAY['https://images.unsplash.com/photo-1626104307021-e5f6d2da70f6?w=800&q=80','https://images.unsplash.com/photo-1615308899406-f3e1b463d65f?w=800&q=80'], 'Подземный паркинг с прямым лифтовым доступом в ЖК.', 'Марьина Роща', 'Марьина Роща', 'underground', ARRAY['Лифт','Кладовая','Мойка'], 55.7965, 37.6169, 4.8, 45),
('ЖК Речной', 'Москва, ул. Набережная, 18', 9500, 8, 'https://images.unsplash.com/photo-1603382965859-4e38c5e2a71f?w=800&q=80', ARRAY['https://images.unsplash.com/photo-1603382965859-4e38c5e2a71f?w=800&q=80','https://images.unsplash.com/photo-1600585154526-990dced4db0d?w=800&q=80'], 'Крытая парковка на -1 этаже с подогревом зимой.', 'Покровское-Стрешнево', 'Стрешнево', 'covered', ARRAY['Охрана','Подогрев','Шиномонтаж'], 55.7634, 37.4789, 4.2, 12),
('ЖК Центральный', 'Москва, ул. Тверская, 15', 15000, 3, 'https://images.unsplash.com/photo-1615308899406-f3e1b463d65f?w=800&q=80', ARRAY['https://images.unsplash.com/photo-1615308899406-f3e1b463d65f?w=800&q=80','https://images.unsplash.com/photo-1626104307021-e5f6d2da70f6?w=800&q=80'], 'Элитный подземный паркинг с персональными местами.', 'Тверской', 'Охотный Ряд', 'underground', ARRAY['Лифт','Кладовая','Автомойка','Шиномонтаж'], 55.7589, 37.5938, 4.9, 78),
('ЖК Южный', 'Москва, ул. Южная, 33', 7000, 12, 'https://images.unsplash.com/photo-1576826962401-62b0e8b3f79d?w=800&q=80', ARRAY['https://images.unsplash.com/photo-1576826962401-62b0e8b3f79d?w=800&q=80','https://images.unsplash.com/photo-1590674899484-d5640f854abd?w=800&q=80'], 'Открытая парковка с асфальтовым покрытием.', 'Южный', 'Пражская', 'ground', ARRAY['Охрана'], 55.6225, 37.6072, 4.0, 8),
('ЖК Звездный', 'Москва, ул. Космонавтов, 7', 11000, 4, 'https://images.unsplash.com/photo-1600585154526-990dced4db0d?w=800&q=80', ARRAY['https://images.unsplash.com/photo-1600585154526-990dced4db0d?w=800&q=80','https://images.unsplash.com/photo-1603382965859-4e38c5e2a71f?w=800&q=80'], 'Крытый тёплый паркинг с СКУД.', 'Свиблово', 'Свиблово', 'covered', ARRAY['Видеонаблюдение','СКУД'], 55.8543, 37.6543, 4.6, 34);

-- --------------------------------------------------------------------
-- 16. Seed: 1 promotion
-- --------------------------------------------------------------------
INSERT INTO public.promotions (title, description, bg_color, text_color, sort_order, starts_at, ends_at)
VALUES ('Добро пожаловать в Запаркуй!', 'Найдите удобное парковочное место в вашем ЖК', '#2563eb', '#ffffff', 1, now(), NULL);

SELECT '✅ Zaparkui clean schema ready' AS status;
