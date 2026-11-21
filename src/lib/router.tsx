import React, { createContext, useContext, useState, useEffect, useMemo, ReactNode } from 'react';

export interface RouteMatch {
  pathname: string;
  search: string;
  queryParams: URLSearchParams;
  route: 'home' | 'directory' | 'hospital' | 'hospital-doctors' | 'doctor' | 'book-date' | 'unknown';
  params: Record<string, string>;
}

interface RouterContextType {
  pathname: string;
  search: string;
  queryParams: URLSearchParams;
  route: RouteMatch['route'];
  params: Record<string, string>;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterContextType | null>(null);

function parseRoute(pathname: string, search: string): RouteMatch {
  const queryParams = new URLSearchParams(search);

  // Permanent redirects for old links
  if (pathname === '/branches' || pathname === '/specialities') {
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', '/directory?type=hospitals');
    }
    return {
      pathname: '/directory',
      search: '?type=hospitals',
      queryParams: new URLSearchParams('?type=hospitals'),
      route: 'directory',
      params: {},
    };
  }

  // Exact home
  if (pathname === '/' || pathname === '') {
    return { pathname, search, queryParams, route: 'home', params: {} };
  }

  // Directory
  if (pathname === '/directory') {
    return { pathname, search, queryParams, route: 'directory', params: {} };
  }

  // /book/date
  if (pathname === '/book/date') {
    return {
      pathname,
      search,
      queryParams,
      route: 'book-date',
      params: {},
    };
  }

  // /hospitals/[slug]/doctors
  const hospDocsMatch = pathname.match(/^\/hospitals\/([^/]+)\/doctors\/?$/);
  if (hospDocsMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'hospital-doctors',
      params: { slug: hospDocsMatch[1] },
    };
  }

  // /hospitals/[slug]
  const hospMatch = pathname.match(/^\/hospitals\/([^/]+)\/?$/);
  if (hospMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'hospital',
      params: { slug: hospMatch[1] },
    };
  }

  // /doctors/[slug]
  const docMatch = pathname.match(/^\/doctors\/([^/]+)\/?$/);
  if (docMatch) {
    return {
      pathname,
      search,
      queryParams,
      route: 'doctor',
      params: { slug: docMatch[1] },
    };
  }

  return { pathname, search, queryParams, route: 'unknown', params: {} };
}

export const RouterProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [currentLocation, setCurrentLocation] = useState(() => ({
    pathname: typeof window !== 'undefined' ? window.location.pathname : '/',
    search: typeof window !== 'undefined' ? window.location.search : '',
  }));

  useEffect(() => {
    const handlePopState = () => {
      setCurrentLocation({
        pathname: window.location.pathname,
        search: window.location.search,
      });
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const navigate = (to: string, options?: { replace?: boolean }) => {
    const [path, queryString] = to.split('?');
    const search = queryString ? `?${queryString}` : '';

    if (options?.replace) {
      window.history.replaceState({}, '', to);
    } else {
      window.history.pushState({}, '', to);
    }

    setCurrentLocation({ pathname: path, search });
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  };

  const parsed = useMemo(
    () => parseRoute(currentLocation.pathname, currentLocation.search),
    [currentLocation.pathname, currentLocation.search]
  );

  return (
    <RouterContext.Provider
      value={{
        pathname: parsed.pathname,
        search: parsed.search,
        queryParams: parsed.queryParams,
        route: parsed.route,
        params: parsed.params,
        navigate,
      }}
    >
      {children}
    </RouterContext.Provider>
  );
};

export function useRouter() {
  const context = useContext(RouterContext);
  if (!context) {
    throw new Error('useRouter must be used within a RouterProvider');
  }
  return context;
}

export interface LinkProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  replace?: boolean;
}

export const Link: React.FC<LinkProps> = ({ to, replace, onClick, children, ...props }) => {
  const { navigate } = useRouter();
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (onClick) onClick(e);
    if (
      !e.defaultPrevented &&
      e.button === 0 &&
      (!props.target || props.target === '_self') &&
      !e.metaKey &&
      !e.ctrlKey &&
      !e.altKey &&
      !e.shiftKey
    ) {
      e.preventDefault();
      navigate(to, { replace });
    }
  };

  return (
    <a href={to} onClick={handleClick} {...props}>
      {children}
    </a>
  );
};

