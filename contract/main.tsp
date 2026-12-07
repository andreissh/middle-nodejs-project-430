import "@typespec/http";

using TypeSpec.Http;

@service(#{ title: "Flight Booking API" })
namespace FlightBookingApi;

model ErrorResponse {
  code: string;
  message: string;
}

model City {
  code: string;
  name: string;
  country?: string;
}

model Money {
  amount: int32;
  currency: string;
}

model Airline {
  code: string;
  name: string;
}

model Flight {
  id: string;
  flightNumber: string;
  airline: Airline;
  origin: City;
  destination: City;
  departureAt: utcDateTime;
  arrivalAt: utcDateTime;
  durationMinutes: int32;
  price: Money;
  seatsAvailable: int32;
}

model Passenger {
  firstName: string;
  lastName: string;
  dateOfBirth: plainDate;
  documentNumber: string;
}

model Contact {
  email: string;
  phone: string;
}

model Booking {
  code: string;
  status: string;
  flight: Flight;
  passengers: Passenger[];
  contact: Contact;
  totalPrice: Money;
  createdAt: utcDateTime;
}

model BookingRequest {
  flightId: string;
  contact: Contact;
  passengers: Passenger[];
}

model CancelBookingRequest {
  lastName: string;
}

@route("/api")
interface Api {
  @get
  @route("/health")
  health(): {
    @statusCode status: 200;
    @body body: { status: string };
  };

  @get
  @route("/cities")
  getCities(): {
    @statusCode status: 200;
    @body body: City[];
  };

  @get
  @route("/flights")
  getFlights(
    @query origin?: string,
    @query destination?: string,
    @query date?: string,
    @query passengers?: int32,
  ): {
    @statusCode status: 200;
    @body body: Flight[];
  } | {
    @statusCode status: 400;
    @body body: ErrorResponse;
  };

  @get
  @route("/flights/{id}")
  getFlightById(@path id: string): {
    @statusCode status: 200;
    @body body: Flight;
  } | {
    @statusCode status: 404;
    @body body: ErrorResponse;
  };

  @post
  @route("/bookings")
  createBooking(@body request: BookingRequest): {
    @statusCode status: 201;
    @body body: Booking;
  } | {
    @statusCode status: 400;
    @body body: ErrorResponse;
  };

  @get
  @route("/bookings/{code}")
  getBooking(
    @path code: string,
    @query lastName?: string,
  ): {
    @statusCode status: 200;
    @body body: Booking;
  } | {
    @statusCode status: 404;
    @body body: ErrorResponse;
  };

  @post
  @route("/bookings/{code}/cancel")
  cancelBooking(
    @path code: string,
    @body request: CancelBookingRequest,
  ): {
    @statusCode status: 200;
    @body body: Booking;
  } | {
    @statusCode status: 404;
    @body body: ErrorResponse;
  };
}
